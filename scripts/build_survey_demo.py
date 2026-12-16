"""Rebuild the downloadable, offline Survey demo from the installed sources."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from starweave import render_survey

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    with ZipFile(ROOT / "examples" / "survey.zip", "w") as archive:
        for name, data in {
            "Survey.html": render_survey().encode(),
            "kepler.csv": (ROOT / "examples" / "kepler.csv").read_bytes(),
            "Observations.md": (ROOT / "docs" / "survey-data.md")
            .read_bytes()
            .replace(b"../examples/kepler.csv", b"kepler.csv")
            .replace(
                b"../scripts/build_survey_data.py",
                b"https://github.com/Sebby1770/starweave/blob/main/scripts/build_survey_data.py",
            ),
            "LICENSE.txt": (ROOT / "LICENSE").read_bytes(),
        }.items():
            archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    main()
