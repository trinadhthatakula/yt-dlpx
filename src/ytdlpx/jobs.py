"""Settings and media jobs for the local web application."""

from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4
import json
import os
import shutil
import subprocess
import tempfile
import threading

import yt_dlp

from .formats import AUDIO_FORMATS, CONVERT_FORMAT_MAP, DOWNLOAD_FORMAT_MAP, QUALITY_MAP

FINISHED = {"Done", "Error", "Cancelled"}
LIMITS = {"download": "max_downloads", "convert": "max_conversions"}
OUTPUT_SETTINGS = ("download_dir", "convert_dir")


def default_settings():
    downloads = str(Path.home() / "Downloads")
    return {
        "appearance_mode": "Dark",
        "download_dir": downloads,
        "convert_dir": downloads,
        "default_quality": "Best Available",
        "max_downloads": 2,
        "max_conversions": 2,
    }


def valid_setting(key, value):
    if key == "appearance_mode":
        return value in ("Dark", "Light", "System")
    if key == "default_quality":
        return isinstance(value, str) and value in QUALITY_MAP
    if key in LIMITS.values():
        upper = 5 if key == "max_downloads" else 4
        return type(value) is int and 1 <= value <= upper
    return isinstance(value, str) and bool(value.strip()) and "\x00" not in value


def is_web_url(value):
    if not isinstance(value, str) or any(character.isspace() for character in value):
        return False
    try:
        url = urlsplit(value)
        return url.scheme in ("http", "https") and bool(url.hostname)
    except ValueError:
        return False


def media_duration(path):
    try:
        result = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
            capture_output=True, text=True, timeout=10, check=True,
        )
        return float(result.stdout.strip())
    except (OSError, ValueError, subprocess.SubprocessError):
        return 0


@dataclass
class Job:
    kind: str
    title: str
    format: str
    output_dir: Path
    source: str | Path
    quality: str = ""
    upload: tempfile.TemporaryDirectory | None = None
    id: str = field(default_factory=lambda: uuid4().hex)
    status: str = "Queued"
    progress: float = 0
    detail: str = ""
    process: subprocess.Popen | None = None

    def snapshot(self):
        return {
            "id": self.id,
            "kind": self.kind,
            "title": self.title,
            "format": self.format,
            "status": self.status,
            "progress": self.progress,
            "detail": self.detail,
        }


class Workspace:
    def __init__(self, settings_path=None, output_roots=()):
        self.settings_path = settings_path or Path.home() / ".config" / "ytdlpx" / "settings.json"
        self.lock = threading.RLock()
        self.jobs = {}
        self.workers = {}
        self.closed = False
        self.settings = default_settings()
        try:
            saved = json.loads(self.settings_path.read_text(encoding="utf-8"))
            self.settings.update({
                key: saved[key] for key in self.settings
                if key in saved and valid_setting(key, saved[key])
            } if isinstance(saved, dict) else {})
        except (OSError, ValueError):
            pass
        self.output_roots = {
            os.path.join(os.path.realpath(os.path.expanduser(path)), "")
            for path in (str(Path.home()), *output_roots, *(self.settings[key] for key in OUTPUT_SETTINGS))
        }

    def output_directory(self, value, *, must_exist=True):
        if not isinstance(value, str) or not value.strip() or "\x00" in value:
            raise ValueError("Enter an output folder.")
        path = os.path.join(os.path.realpath(os.path.expanduser(value.strip())), "")
        for root in self.output_roots:
            if path.startswith(root):
                if must_exist and not os.path.isdir(path):
                    raise ValueError(f"Output folder does not exist: {path}")
                return Path(path)
        raise ValueError("Choose a folder in your home directory or add an output root when launching the app.")

    def get_settings(self):
        with self.lock:
            return self.settings.copy()

    def save_settings(self, changes):
        with self.lock:
            for key, value in changes.items():
                if key not in self.settings or not valid_setting(key, value):
                    raise ValueError(f"Invalid setting: {key}")
                if key in OUTPUT_SETTINGS:
                    self.output_directory(value, must_exist=False)
            settings = self.settings | changes
            self.settings_path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=self.settings_path.parent, delete=False
            ) as stream:
                pending = Path(stream.name)
                try:
                    json.dump(settings, stream, indent=4)
                    stream.close()
                    pending.replace(self.settings_path)
                finally:
                    pending.unlink(missing_ok=True)
            self.settings = settings
            self._dispatch()
            return settings.copy()

    def snapshots(self):
        with self.lock:
            return [job.snapshot() for job in self.jobs.values()]

    def add_downloads(self, urls, format_name, quality, directory):
        if not isinstance(urls, list) or not urls or not all(map(is_web_url, urls)):
            raise ValueError("Enter one or more HTTP or HTTPS links, one per line.")
        if not isinstance(format_name, str) or format_name not in DOWNLOAD_FORMAT_MAP:
            raise ValueError("Choose a download format.")
        if not isinstance(quality, str) or quality not in QUALITY_MAP:
            raise ValueError("Choose a video quality.")
        folder = self.output_directory(directory)
        with self.lock:
            self._check_open()
            for url in urls:
                job = Job("download", url, format_name, folder, url, quality)
                self.jobs[job.id] = job
            self._dispatch()

    def add_conversion(self, upload, source, name, format_name, folder):
        with self.lock:
            self._check_open()
            job = Job("convert", name, format_name, folder, source, upload=upload)
            self.jobs[job.id] = job
            self._dispatch()

    def action(self, kind, action, job_id=None):
        with self.lock:
            if action == "clear":
                self.jobs = {
                    key: job for key, job in self.jobs.items()
                    if job.kind != kind or job.status not in FINISHED
                }
            elif action == "cancel":
                job = self.jobs.get(job_id) if isinstance(job_id, str) else None
                if not job or job.kind != kind:
                    raise ValueError("That job is no longer in the queue.")
                self._cancel(job)
            elif action == "stop":
                for job in self.jobs.values():
                    if job.kind == kind:
                        self._cancel(job)
            else:
                raise ValueError("Unknown queue action.")

    def close(self):
        with self.lock:
            self.closed = True
            for job, _ in self.workers.values():
                self._cancel(job)
            for job in self.jobs.values():
                self._cancel(job)
            threads = [thread for _, thread in self.workers.values()]
        for thread in threads:
            thread.join(timeout=1)

    def _check_open(self):
        if self.closed:
            raise ValueError("The server is shutting down.")

    def _cancel(self, job):
        if job.status in FINISHED:
            return
        job.status = "Cancelled"
        job.detail = ""
        if job.process is not None:
            try:
                job.process.terminate()
            except ProcessLookupError:
                pass
        if job.id not in self.workers and job.upload is not None:
            job.upload.cleanup()

    def _dispatch(self):
        if self.closed:
            return
        for kind, limit in LIMITS.items():
            active = sum(job.kind == kind for job, _ in self.workers.values())
            for job in self.jobs.values():
                if active >= self.settings[limit]:
                    break
                if job.kind == kind and job.status == "Queued":
                    job.status = "Downloading" if kind == "download" else "Converting"
                    thread = threading.Thread(target=self._run, args=(job,), daemon=True)
                    self.workers[job.id] = (job, thread)
                    thread.start()
                    active += 1

    def _run(self, job):
        try:
            if job.kind == "download":
                self._download(job)
            else:
                self._convert(job)
        except Exception as error:
            self._update(job, status="Error", detail=str(error)[-400:])
        finally:
            try:
                if job.upload is not None:
                    job.upload.cleanup()
            finally:
                with self.lock:
                    del self.workers[job.id]
                    self._dispatch()

    def _update(self, job, **changes):
        with self.lock:
            if job.status != "Cancelled":
                for key, value in changes.items():
                    setattr(job, key, value)

    def _download(self, job):
        config = DOWNLOAD_FORMAT_MAP[job.format]
        selector = config["format"]
        quality = QUALITY_MAP[job.quality]
        if job.format not in AUDIO_FORMATS and quality:
            selector = selector.replace("bestvideo", f"bestvideo{quality}")

        def check_cancelled():
            with self.lock:
                if job.status == "Cancelled":
                    raise yt_dlp.utils.DownloadCancelled()

        def update_progress(info):
            check_cancelled()
            if info["status"] == "downloading":
                total = info.get("total_bytes") or info.get("total_bytes_estimate")
                progress = info.get("downloaded_bytes", 0) / total if total else 0
                speed = (info.get("_speed_str") or "").strip()
                eta = (info.get("_eta_str") or "").strip()
                detail = " · ".join(part for part in (speed, f"ETA {eta}" if eta else "") if part)
                self._update(job, status="Downloading", progress=min(progress, 1), detail=detail)
            elif info["status"] == "finished":
                self._update(job, status="Converting", progress=1, detail="Processing media")

        def update_title(info, *, incomplete):
            check_cancelled()
            title = info.get("title")
            if title and (info.get("_type") in ("playlist", "multi_video") or job.title == job.source):
                self._update(job, title=title)

        options = {
            **config,
            "format": selector,
            "outtmpl": str(job.output_dir / "%(title)s.%(ext)s"),
            "progress_hooks": [update_progress],
            "postprocessor_hooks": [lambda _: check_cancelled()],
            "match_filter": update_title,
            "quiet": True,
            "no_warnings": True,
            "noplaylist": False,
            "socket_timeout": 15,
        }
        check_cancelled()
        with yt_dlp.YoutubeDL(options) as downloader:
            downloader.download([job.source])
        self._update(job, status="Done", progress=1, detail=str(job.output_dir))

    def _convert(self, job):
        config = CONVERT_FORMAT_MAP[job.format]
        duration = media_duration(job.source)
        with tempfile.TemporaryDirectory(prefix=".ytdlpx-", dir=job.output_dir) as directory:
            pending = Path(directory) / f"output.{config['ext']}"
            with tempfile.TemporaryFile(mode="w+t", encoding="utf-8", errors="replace") as errors:
                with self.lock:
                    if job.status == "Cancelled":
                        return
                    job.process = subprocess.Popen(
                        ["ffmpeg", "-nostdin", "-v", "error", "-i", str(job.source),
                         *config["args"], "-progress", "pipe:1", "-nostats", str(pending)],
                        stdout=subprocess.PIPE, stderr=errors, text=True, encoding="utf-8",
                        errors="replace",
                    )
                with job.process.stdout as progress:
                    for line in progress:
                        key, _, value = line.strip().partition("=")
                        if key == "out_time_us" and duration > 0:
                            try:
                                fraction = min(1, max(0, int(value) / 1_000_000 / duration))
                            except ValueError:
                                continue
                            self._update(job, progress=fraction)
                code = job.process.wait()
                with self.lock:
                    job.process = None
                    if job.status == "Cancelled":
                        return
                    if code != 0:
                        errors.seek(0)
                        raise RuntimeError(errors.read(2048).strip() or f"FFmpeg exited with code {code}.")
                    output = self._publish_conversion(job, pending)
                    self._update(job, status="Done", progress=1, detail=str(output))

    @staticmethod
    def _publish_conversion(job, pending):
        stem = Path(job.title).stem.encode("utf-8")[:220].decode("utf-8", errors="ignore")
        stem = stem.rstrip(". ") or "media"
        number = 1
        while True:
            suffix = "" if number == 1 else f" ({number})"
            output = job.output_dir / f"{stem}{suffix}{pending.suffix}"
            try:
                with output.open("xb"):
                    pass
            except FileExistsError:
                number += 1
                continue
            try:
                pending.replace(output)
            except OSError:
                output.unlink(missing_ok=True)
                raise
            return output


def missing_tools():
    return [tool for tool in ("ffmpeg", "ffprobe") if not shutil.which(tool)]
