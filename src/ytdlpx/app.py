"""Serve the browser interface and API on the local machine."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
import shutil
import tempfile
from urllib.parse import parse_qs, unquote, urlsplit
import webbrowser

from . import __version__
from .formats import AUDIO_FORMATS, CONVERT_FORMAT_GROUPS, CONVERT_FORMAT_MAP, QUALITY_MAP, VIDEO_FORMATS
from .jobs import LIMITS, Workspace, missing_tools

WEB_ROOT = Path(__file__).with_name("web")
HOST = "127.0.0.1"
PORT = 8765
DEV_ORIGIN = "http://127.0.0.1:5173"
MAX_UPLOAD = 8 * 1024 ** 3
BUNDLE_TYPES = {
    ".css": "text/css",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".woff2": "font/woff2",
}


class LocalServer(ThreadingHTTPServer):
    def __init__(self, port, workspace, dev=False):
        self.workspace = workspace
        root = WEB_ROOT.resolve()
        self.assets = {}
        for asset in root.rglob("*"):
            if asset.is_symlink() or not asset.is_file():
                continue
            content_type = (
                BUNDLE_TYPES.get(asset.suffix)
                or mimetypes.guess_type(asset)[0]
                or "application/octet-stream"
            )
            self.assets[f"/{asset.relative_to(root).as_posix()}"] = (asset, content_type)
        if "/index.html" in self.assets:
            self.assets["/"] = self.assets["/index.html"]
        super().__init__((HOST, port), Handler)
        self.host = f"{HOST}:{self.server_port}"
        self.origin = f"http://{self.host}"
        self.allowed_origins = {self.origin}
        if dev:
            self.allowed_origins.add(DEV_ORIGIN)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if not self._allow_request():
            return
        path = urlsplit(self.path).path
        if path == "/api/status":
            self._json({
                "settings": self.server.workspace.get_settings(),
                "downloadFormats": {"Video": VIDEO_FORMATS, "Audio": AUDIO_FORMATS},
                "conversionFormats": CONVERT_FORMAT_GROUPS,
                "qualities": list(QUALITY_MAP),
                "missingTools": missing_tools(),
                "version": __version__,
            })
        elif path == "/api/jobs":
            self._json({"jobs": self.server.workspace.snapshots()})
        elif path.startswith("/api/"):
            self._json({"error": "Unknown API route."}, 404)
        else:
            self._static(path)

    def do_POST(self):
        if not self._allow_request(mutation=True):
            return
        path = urlsplit(self.path)
        workspace = self.server.workspace
        try:
            if path.path == "/api/conversions":
                self._upload(parse_qs(path.query))
                self._json({"jobs": workspace.snapshots()}, 201)
            elif path.path == "/api/downloads":
                body = self._read_json()
                workspace.add_downloads(
                    body.get("urls"), body.get("format"), body.get("quality"), body.get("directory")
                )
                self._json({"jobs": workspace.snapshots()}, 201)
            elif path.path == "/api/settings":
                self._json({"settings": workspace.save_settings(self._read_json())})
            elif path.path == "/api/jobs/action":
                body = self._read_json()
                kind = body.get("kind")
                if not isinstance(kind, str) or kind not in LIMITS:
                    raise ValueError("Choose a queue.")
                workspace.action(kind, body.get("action"), body.get("id"))
                self._json({"jobs": workspace.snapshots()})
            else:
                self._json({"error": "Unknown API route."}, 404)
        except ValueError as error:
            self._json({"error": str(error)}, 400)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except OSError as error:
            self._json({"error": str(error)}, 500)

    def _allow_request(self, mutation=False):
        origin = self.headers.get("Origin")
        allowed = (
            self.headers.get("Host") == self.server.host
            and (origin is None or origin in self.server.allowed_origins)
            and self.headers.get("Sec-Fetch-Site") != "cross-site"
            and (not mutation or self.headers.get("X-YTDLPX-Request") == "1")
        )
        if not allowed:
            self._json({"error": "Request must come from the local app."}, 403)
        return allowed

    def _content_length(self, limit):
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            raise ValueError("The request is missing a valid content length.") from None
        if not 0 < length <= limit:
            raise ValueError(f"Request size must be between 1 and {limit:,} bytes.")
        return length

    def _read_json(self):
        if self.headers.get_content_type() != "application/json":
            raise ValueError("Expected a JSON request.")
        raw = self.rfile.read(self._content_length(1024 * 1024))
        try:
            body = json.loads(raw)
        except (ValueError, RecursionError):
            raise ValueError("Invalid JSON request.") from None
        if not isinstance(body, dict):
            raise ValueError("Expected a JSON object.")
        return body

    def _upload(self, fields):
        if self.headers.get_content_type() != "application/octet-stream":
            raise ValueError("Expected a media file.")
        remaining = self._content_length(MAX_UPLOAD)
        name = fields.get("name", [""])[0].replace("\\", "/").rsplit("/", 1)[-1]
        name = re.sub(r'[<>:"|?*\x00-\x1f]', "_", name).strip(". ")
        if not name:
            raise ValueError("Choose a media file with a valid name.")
        format_name = fields.get("format", [""])[0]
        if format_name not in CONVERT_FORMAT_MAP:
            raise ValueError("Choose a conversion format.")
        folder = self.server.workspace.output_directory(fields.get("directory", [None])[0])
        upload = tempfile.TemporaryDirectory(prefix="ytdlpx-upload-")
        source = Path(upload.name) / "input"
        try:
            with source.open("wb") as stream:
                while remaining:
                    data = self.rfile.read(min(remaining, 1024 * 1024))
                    if not data:
                        raise ValueError("The file upload was interrupted.")
                    stream.write(data)
                    remaining -= len(data)
            self.server.workspace.add_conversion(upload, source, name, format_name, folder)
        except BaseException:
            upload.cleanup()
            raise

    def _static(self, path):
        asset = self.server.assets.get(unquote(path))
        if asset is None:
            self._json({"error": "File not found."}, 404)
            return
        file, content_type = asset
        try:
            stream = file.open("rb")
        except FileNotFoundError:
            self._json({"error": "File not found."}, 404)
            return
        with stream:
            self._headers(200, content_type, os.fstat(stream.fileno()).st_size)
            shutil.copyfileobj(stream, self.wfile)

    def _json(self, data, status=200):
        payload = json.dumps(data).encode("utf-8")
        self._headers(status, "application/json; charset=utf-8", len(payload))
        self.wfile.write(payload)

    def _headers(self, status, content_type, length):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        )
        self.end_headers()

    def log_message(self, _format, *args):
        # Polling is frequent and request paths may contain private filenames.
        pass


def main():
    parser = argparse.ArgumentParser(description="Run the YT-DLPx local web app.")
    parser.add_argument("--port", type=int, default=PORT, help=f"local port (default {PORT})")
    parser.add_argument("--no-browser", action="store_true", help="print the URL without opening it")
    parser.add_argument("--dev", action="store_true", help="serve the API for the Vite development server")
    parser.add_argument("--output-root", action="append", default=[], help="allow an additional output folder tree")
    args = parser.parse_args()

    if not 0 <= args.port <= 65535:
        parser.error("port must be between 0 and 65535")
    if not args.dev and not (WEB_ROOT / "index.html").is_file():
        parser.error("browser assets are missing. Run npm ci --prefix frontend and npm run build --prefix frontend.")

    workspace = Workspace(output_roots=args.output_root)
    try:
        with LocalServer(args.port, workspace, args.dev) as server:
            print(f"YT-DLPx is running at {server.origin} (Ctrl+C to stop)", flush=True)
            if args.dev:
                print(f"Vite development UI: {DEV_ORIGIN}", flush=True)
            elif not args.no_browser:
                webbrowser.open(server.origin)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        parser.exit(1, f"Could not start YT-DLPx: {error}\n")
    finally:
        workspace.close()


if __name__ == "__main__":
    main()
