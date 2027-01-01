"""Build the portable Voyager download from the installed package and docs."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from starweave.voyager import render_voyager

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    # Read everything before opening the output so a missing asset or invalid
    # module cannot truncate the checked-in demo.
    contents = {
        "Voyager.html": render_voyager().encode(),
        "Prism data.md": (ROOT / "docs" / "prism-data.md").read_bytes().replace(
            b"](../", b"](https://github.com/Sebby1770/starweave/blob/main/"
        ),
        "Doppler data.md": (ROOT / "docs" / "doppler-data.md").read_bytes().replace(
            b"](../", b"](https://github.com/Sebby1770/starweave/blob/main/"
        ),
        "Catalogue.md": (ROOT / "docs" / "voyager-data.md")
        .read_bytes()
        .replace(
            b"](../",
            b"](https://github.com/Sebby1770/starweave/blob/main/",
        ),
        "Inter-LICENSE.txt": (
            ROOT / "src/starweave/static/Inter-LICENSE.txt"
        ).read_bytes(),
        "LICENSE.txt": (ROOT / "LICENSE").read_bytes(),
    }
    with ZipFile(ROOT / "examples" / "voyager.zip", "w") as archive:
        for name, data in contents.items():
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    main()
