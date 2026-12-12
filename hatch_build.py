"""Bundle the Vite frontend with the Python distributions."""

from pathlib import Path
import shutil
import subprocess

from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class CustomBuildHook(BuildHookInterface):
    def initialize(self, version, build_data):
        if version == "editable":
            return
        root = Path(self.root)
        frontend = root / "frontend"
        entry = root / "src" / "ytdlpx" / "web" / "index.html"
        if (frontend / "package.json").is_file() and (
            self.target_name == "sdist" or (root / ".git").exists() or not entry.is_file()
        ):
            npm = shutil.which("npm")
            if npm is None:
                raise RuntimeError("Install Node.js and npm to build YT-DLPx from a checkout.")
            subprocess.run([npm, "ci"], cwd=frontend, check=True)
            subprocess.run([npm, "run", "build"], cwd=frontend, check=True)
        if not entry.is_file():
            raise RuntimeError("The built YT-DLPx frontend is missing.")
