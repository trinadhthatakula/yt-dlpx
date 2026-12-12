# YT-DLPx

YT-DLPx is a local web app for downloading video, audio, and playlists with yt-dlp and converting media files with FFmpeg. The Python app opens the React interface in your browser and saves media to the output folders you choose.

## Features

- **Download** one or more media links. Choose a format and video quality, track speed and progress, and cancel queued or active jobs.
- **Convert** local video and audio files. Choose files in the browser or drag them onto the page. The Python app stages them temporarily and saves completed conversions to your chosen folder.
- **Settings** include light, dark, and system themes, default output locations, video quality, and separate concurrency limits for downloads and conversions. Preferences are saved in `~/.config/ytdlpx/settings.json`.

## Install and run

Install Python 3.11–3.13 and put `ffmpeg` and `ffprobe` on your PATH. On macOS, use `brew install ffmpeg`. On Debian or Ubuntu, use `sudo apt install ffmpeg`.

Install the package using pipx or uv.

```sh
pipx install ytdlpx
# Or
uv tool install ytdlpx
```

Run `yt-dlpx` to open [the local app](http://127.0.0.1:8765). Keep the Python process running while using the browser. Press Ctrl+C in the terminal to shut it down. Use `yt-dlpx --no-browser` to print the URL, or `yt-dlpx --port 9000` to choose another local port.

Save media in your home directory or a previously saved output folder. To allow another location, launch with `yt-dlpx --output-root /Volumes/Media`. Repeat `--output-root` for additional locations.

To update, use `pipx upgrade ytdlpx` or `uv tool upgrade ytdlpx`.

## Develop from a checkout

Install [uv](https://docs.astral.sh/uv/) and Node.js 20.19+ or 22.12+. To build the frontend and run the app from source:

```sh
uv sync
npm ci --prefix frontend
npm run build --prefix frontend
uv run yt-dlpx
```

For frontend development with hot reload, run `uv run yt-dlpx --dev` in one terminal and `npm run dev --prefix frontend` in another. Open [the Vite dev server](http://127.0.0.1:5173). Vite proxies API requests to the Python process on port 8765.

`uv build` builds the browser assets and bundles them into the Python distribution. The installed wheel launches without Node.js.

## License

YT-DLPx is licensed under the [GNU General Public License v3.0](LICENSE).
