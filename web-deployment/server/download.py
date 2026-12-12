"""Download a single media result in a non-persistent Vercel Sandbox."""

import json
from pathlib import Path
import re
import sys
import time

import yt_dlp


MAX_BYTES = 200 * 1024 ** 2
FORMATS = {
    "mp4": {
        "format": "bestvideo[ext=mp4][height<=?1080]+bestaudio[ext=m4a]/best[ext=mp4][height<=?1080]",
        "merge_output_format": "mp4",
    },
    "mp3": {
        "format": "bestaudio/best",
        "postprocessors": [{
            "key": "FFmpegExtractAudio",
            "preferredcodec": "mp3",
            "preferredquality": "192",
        }],
    },
}


class QuietLogger:
    def debug(self, message):
        pass

    warning = debug
    error = debug


def download(url, format_name, folder):
    folder.mkdir()
    status = folder / "status.json"
    pending = folder / "status.tmp"

    def publish(phase, **details):
        pending.write_text(json.dumps({"phase": phase, **details}), encoding="utf-8")
        pending.replace(status)

    last_report = 0.0

    def progress(event):
        nonlocal last_report
        if event["status"] == "downloading":
            downloaded = event.get("downloaded_bytes") or 0
            total = event.get("total_bytes") or event.get("total_bytes_estimate") or 0
            if downloaded > MAX_BYTES:
                raise yt_dlp.utils.DownloadError("Download exceeds the size limit.")
            now = time.monotonic()
            if now - last_report >= 0.75:
                last_report = now
                details = {"percent": min(99, int(downloaded * 100 / total))} if total else {}
                publish("fetching", **details)
        elif event["status"] == "finished":
            publish("processing")

    def check_media(info, *, incomplete):
        if info.get("live_status") in ("is_live", "is_upcoming"):
            raise yt_dlp.utils.DownloadError("Live streams and upcoming videos are unsupported.")

    options = {
        **FORMATS[format_name],
        "outtmpl": str(folder / "media.%(ext)s"),
        "noplaylist": True,
        "playlist_items": "1",
        "max_filesize": MAX_BYTES,
        "socket_timeout": 15,
        "retries": 2,
        "fragment_retries": 2,
        "logger": QuietLogger(),
        "js_runtimes": {"node": {}},
        "match_filter": check_media,
        "progress_hooks": [progress],
        "postprocessor_hooks": [lambda _: publish("processing")],
    }
    publish("starting")
    try:
        with yt_dlp.YoutubeDL(options) as downloader:
            info = downloader.extract_info(url, download=True)
        result = folder / f"media.{format_name}"
        if not result.is_file():
            publish("failed", message="No file was produced. Try another link or format.")
            return 1
        if not 0 < result.stat().st_size <= MAX_BYTES:
            result.unlink()
            publish("failed", message="The file exceeds the 200 MiB download limit or is empty.")
            return 1
        if info and "entries" in info:
            info = next((item for item in info["entries"] if item), None)
        title = (info or {}).get("title") or "media"
        title = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', "_", title)[:140].strip(". ")
        title = title.encode("utf-8", "replace").decode("utf-8")
        publish("ready", filename=f"{title or 'media'}.{format_name}", bytes=result.stat().st_size)
        return 0
    except yt_dlp.utils.DownloadError:
        publish("failed", message="This media could not be downloaded. Try a public, non-live link or another format.")
        return 1


if __name__ == "__main__":
    raise SystemExit(download(sys.argv[2], sys.argv[1], Path("download")))
