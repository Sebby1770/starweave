"""Rebuild the two offline downloads linked in the README."""

from __future__ import annotations

import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from starweave import render_orbit, render_system

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    examples = ROOT / "examples"
    for name, render in (("aurelia", render_orbit), ("solara", render_system)):
        recipe = (examples / f"{name}.json").read_bytes()
        viewer = render(json.loads(recipe)).encode("utf-8")
        files = {
            f"{name.title()}.html": viewer,
            f"{name}.json": recipe,
            "LICENSE.txt": (ROOT / "LICENSE").read_bytes(),
        }
        with ZipFile(examples / f"{name}.zip", "w") as archive:
            for filename, content in files.items():
                archive.writestr(ZipInfo(filename), content, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    main()
