"""Rebuild the small offline demo linked in the README from checked-out sources."""

from __future__ import annotations

import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from starweave import render_orbit

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    examples = ROOT / "examples"
    recipe = (examples / "aurelia.json").read_bytes()
    globe = render_orbit(json.loads(recipe)).encode("utf-8")
    files = {
        "Aurelia.html": globe,
        "aurelia.json": recipe,
        "LICENSE.txt": (ROOT / "LICENSE").read_bytes(),
    }
    with ZipFile(examples / "aurelia.zip", "w") as archive:
        for name, content in files.items():
            archive.writestr(ZipInfo(name), content, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    main()
