"""Convert the locked runtime SBOM to a GitHub dependency snapshot."""

import json
import os
import sys
import tomllib
from datetime import datetime, timezone
from pathlib import Path


sbom = json.load(sys.stdin)
lock = tomllib.loads(Path("uv.lock").read_text(encoding="utf-8"))
project = next(package for package in lock["package"] if package["source"].get("editable") == ".")
direct = {dependency["name"] for dependency in project.get("dependencies", [])}

components = {
    component["bom-ref"]: component
    for component in sbom["components"]
    if "purl" in component
}
edges = {dependency["ref"]: dependency.get("dependsOn", []) for dependency in sbom["dependencies"]}
resolved = {
    component["purl"]: {
        "package_url": component["purl"],
        "relationship": "direct" if component["name"] in direct else "indirect",
        "scope": "runtime",
        "dependencies": [components[child]["purl"] for child in edges.get(ref, []) if child in components],
    }
    for ref, component in components.items()
}
snapshot = {
    "version": 0,
    "sha": os.environ["GITHUB_SHA"],
    "ref": os.environ["GITHUB_REF"],
    "job": {"id": os.environ["GITHUB_RUN_ID"], "correlator": "uv-lockfile"},
    "detector": {"name": "uv-lockfile", "version": "1", "url": "https://docs.astral.sh/uv/"},
    "scanned": datetime.now(timezone.utc).isoformat(),
    "manifests": {
        "uv.lock": {"name": "uv.lock", "file": {"source_location": "uv.lock"}, "resolved": resolved},
    },
}
print(json.dumps(snapshot))
