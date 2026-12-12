# Repository Guidelines

## Project Structure

`src/ytdlpx/app.py` contains the CustomTkinter interface, yt-dlp download queue, FFmpeg conversion workers, and settings logic. The `yt-dlpx` console command calls `ytdlpx.app:main`. Package metadata and dependencies live in `pyproject.toml`, the package version also appears in `src/ytdlpx/__init__.py`, and README screenshots live in `images/`. The workflow in `.github/workflows/publish.yml` builds and publishes distributions when a `v*` tag is pushed.

## Build and Run Locally

Use Python 3.11–3.13 with Tcl/Tk support, and put `ffmpeg` and `ffprobe` on your PATH.

- `uv sync` installs the project and its dependencies in the local environment. On macOS, install Homebrew's `python@3.13` and `python-tk@3.13`, then select the interpreter with `uv sync --python "$(brew --prefix python@3.13)/bin/python3.13"`.
- `uv run yt-dlpx` launches the packaged entry point. `uv run python src/ytdlpx/app.py` runs the source directly.
- `uv build` uses Hatchling to build a wheel and source distribution in `dist/`.

## Coding Style

Use four spaces for indentation, `snake_case` for functions and variables, `PascalCase` for classes, and `UPPER_SNAKE_CASE` for constants. Reuse the existing theme tokens for light and dark modes. Send worker updates through the UI queue and apply widget changes on the Tk thread. The repository has no configured formatter or linter.

## Testing

The repository has no automated test suite or coverage threshold. Run `uv run python -m compileall -q src` for a syntax check, then launch the GUI and exercise the changed flow. For queue changes, verify progress, cancellation, and the resulting file with a short download or local conversion. For settings changes, restart the app and verify that the updated settings persist.

## Commits and Pull Requests

Follow the recent Git history with short, imperative subjects such as `fix: handle cancelled conversions` or `docs: update installation steps`. In the PR, describe the user-visible change, link any related issue, and record the OS and manual checks performed. Include screenshots for visible UI changes.
