"""Test the packaged catalogue filters, portable HTML and downloadable demo."""

import base64
import csv
import hashlib
import json
import math
import re
import tempfile
import unittest
import zipfile
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from starweave import voyager
from starweave.cli import main
from starweave.voyager import query_voyager, render_voyager

ROOT = Path(__file__).resolve().parents[1]


def payload(html):
    return json.loads(html.split('id="voyagerData">', 1)[1].split("<", 1)[0])


class VoyagerQueryTests(unittest.TestCase):
    def test_full_table_contains_only_mappable_planets(self):
        source = json.loads(
            (ROOT / "src/starweave/static/voyager-data.json").read_bytes()
        )
        data = query_voyager()
        self.assertEqual(data["date"], source["date"])
        self.assertEqual(data["columns"], [*source["columns"], "distance_ly"])
        expected = [r for r in source["rows"] if None not in r[2:5]]
        expected.sort(key=lambda row: (row[4], row[0].casefold()))
        self.assertEqual(len(data["rows"]), len(expected))
        for actual, original in zip(data["rows"], expected, strict=True):
            self.assertEqual(actual[:-1], original)
            self.assertEqual(actual[-1], original[4] * 3.261563777)

    def test_filter_by_exact_distance_method_and_discovery_year(self):
        distance = query_voyager(planet="51 Peg b")["rows"][0][-1]
        self.assertAlmostEqual(distance, 50.43, places=2)
        options = {"method": "radial velocity", "year": 1995}
        at = query_voyager(**options, within=distance)
        closer = query_voyager(**options, within=math.nextafter(distance, 0))
        self.assertIn("51 Peg b", [r[0] for r in at["rows"]])
        self.assertNotIn("51 Peg b", [r[0] for r in closer["rows"]])
        self.assertEqual(query_voyager(within=1)["rows"], [])
        with self.assertRaisesRegex(ValueError, "outside the filters"):
            query_voyager(planet="51 Peg b", year=1994)

    def test_size_bands_partition_known_radii_and_include_upper_boundary(self):
        all_rows = query_voyager()["rows"]
        known = {row[0] for row in all_rows if row[8] is not None}
        matched = []
        for size, lower, upper in (
            ("small", 0, 1.25),
            ("medium", 1.25, 4),
            ("large", 4, math.inf),
        ):
            for row in query_voyager(size=size)["rows"]:
                self.assertTrue(lower < row[8] <= upper)
                matched.append(row[0])
        self.assertCountEqual(known, matched)

    def test_cli_table_formats_preserve_columns_and_missing_values(self):
        with tempfile.TemporaryDirectory() as d, redirect_stdout(StringIO()):
            base = Path(d) / "nested" / "data"
            args = [
                "voyager",
                "--year",
                "2017",
                "--method",
                "transit",
                "--within",
                "150",
            ]
            for suffix in (".csv", ".json"):
                self.assertEqual(
                    main([*args, "--out", str(base.with_suffix(suffix))]), 0
                )
            table = json.loads(base.with_suffix(".json").read_bytes())
            with base.with_suffix(".csv").open(encoding="utf-8", newline="") as stream:
                header, *records = csv.reader(stream)
            self.assertEqual(header, table["columns"])
            self.assertTrue(any(None in row for row in table["rows"]))
            self.assertIn("TRAPPIST-1 e", [r[0] for r in records])
            for values, row in zip(records, table["rows"], strict=True):
                self.assertEqual(values, ["" if x is None else str(x) for x in row])
                self.assertLessEqual(row[-1], 150)
                self.assertLessEqual(row[5], 2017)
                self.assertEqual(row[6], "Transit")

    def test_cli_errors_leave_existing_output_intact(self):
        with tempfile.TemporaryDirectory() as d, redirect_stderr(StringIO()):
            path = Path(d) / "viewer.html"
            path.write_bytes(b"original")
            for flag, value in (
                ("--year", "1991"),
                ("--year", "9000"),
                ("--method", "Transit-like"),
                ("--within", "inf"),
                ("--within", "nan"),
                ("--within", "0"),
                ("--within", "1"),
                ("--view", "unknown"),
                ("--planet", "TRAPPIST-1"),
                ("--planet", "Kepler-1676 b"),  # Missing archive distance.
                ("--out", str(path.with_suffix(".pdf"))),
            ):
                with self.subTest(value=value), self.assertRaises(SystemExit) as error:
                    main(["voyager", "--out", str(path), flag, value])
                self.assertEqual(error.exception.code, 2)
                self.assertEqual(path.read_bytes(), b"original")

    def test_cli_rejects_view_for_table_downloads(self):
        with tempfile.TemporaryDirectory() as d:
            for suffix in (".csv", ".json"):
                path = Path(d) / f"catalogue{suffix}"
                with self.subTest(suffix=suffix), redirect_stderr(StringIO()) as err:
                    with self.assertRaises(SystemExit) as error:
                        main(["voyager", "--view", "system", "--out", str(path)])
                    self.assertEqual(error.exception.code, 2)
                    self.assertIn("--view is only available for HTML", err.getvalue())
                    self.assertFalse(path.exists())


class VoyagerViewerTests(unittest.TestCase):
    def test_cli_view_preserves_initial_planet(self):
        with tempfile.TemporaryDirectory() as d, redirect_stdout(StringIO()):
            path = Path(d) / "viewer.html"
            planet = "TRAPPIST-1 e"
            args = ["voyager", "--planet", planet, "--out", str(path)]
            for view in ("system", "gravity", "plot", "list", "map"):
                with self.subTest(view=view):
                    self.assertEqual(main([*args, "--view", view]), 0)
                    initial = payload(path.read_text(encoding="utf-8"))["initial"]
                    self.assertEqual(initial.get("view", "map"), view)
                    self.assertEqual(initial["planet"], planet)

    def test_doppler_archive_selection_and_embedded_csv(self):
        viewer = render_voyager(planet="GJ 876 b", view="doppler")
        self.assertEqual(payload(viewer)["initial"]["planet"], "GJ 876 b")
        with self.assertRaisesRegex(ValueError, "Doppler target"):
            render_voyager(view="doppler", planet="TRAPPIST-1 e")
        data = ROOT / "scripts/data/51-peg.csv"
        unsafe = "</script><script>bad()"
        html = render_voyager(
            view="doppler", rv_csv=data.read_text(), rv_name=unsafe, star_mass=1.07
        )
        self.assertNotIn(unsafe, html)
        self.assertEqual(payload(html)["local"]["name"], unsafe)
        self.assertEqual(payload(html)["initial"]["target"], "local")
        self.assertEqual(len(payload(html)["local"]["rv"]), 41)
        with tempfile.TemporaryDirectory() as d, redirect_stdout(StringIO()):
            path = Path(d) / "my.html"
            args = ["voyager", "--rv-csv", str(data), "--out", str(path)]
            self.assertEqual(main([*args, "--star-mass", "1.07"]), 0)
            self.assertEqual(payload(path.read_text())["initial"]["view"], "doppler")
            original = path.read_bytes()
            for extra in (
                [],
                ["--star-mass", "nan"],
                ["--star-mass", "1", "--view", "map"],
                ["--star-mass", "1", "--planet", "51 Peg b"],
            ):
                with self.subTest(extra=extra), redirect_stderr(StringIO()):
                    with self.assertRaises(SystemExit):
                        main([*args, *extra])
                    self.assertEqual(path.read_bytes(), original)

    def test_prism_archive_selection_and_embedded_csv(self):
        path = ROOT / "scripts/data/prism/wasp-39-g395h.csv"
        with tempfile.TemporaryDirectory() as d, redirect_stdout(StringIO()):
            viewer = Path(d) / "my.html"
            for options, source in (
                (["--view", "prism"], "wasp-39-prism"),
                (["--view", "prism", "--planet", "LHS 475 b"], "lhs-475-g395h"),
                (["--spectrum", "wasp-39-g395h"], "wasp-39-g395h"),
                (["--spectrum-csv", str(path)], "local"),
            ):
                with self.subTest(source=source):
                    bands = ["3.8", "4.0", "4.2", "4.5", "4.7", "4.9"]
                    args = [
                        "voyager",
                        *options,
                        "--continuum",
                        "flat",
                        "--bands",
                        *bands,
                        "--out",
                        str(viewer),
                    ]
                    self.assertEqual(main(args), 0)
                    data = payload(viewer.read_text(encoding="utf-8"))
                    initial = data["initial"]
                    self.assertEqual(initial["view"], "prism")
                    self.assertEqual(initial["spectrum"], source)
                    self.assertEqual(initial["bands"], ",".join(bands))
                    self.assertEqual(initial["continuum"], "flat")
                    spectra = {s["id"]: s for s in data["spectra"]}
                    if source == "local":
                        self.assertEqual(
                            spectra[source]["rows"], spectra["wasp-39-g395h"]["rows"]
                        )
                    else:
                        self.assertNotIn("local", spectra)
                    if "--planet" in options:
                        self.assertEqual(initial["planet"], spectra[source]["planet"])

    def test_python_api_rejects_conflicting_spectrum_inputs(self):
        for options in (
            dict(view="map", spectrum="wasp-39-prism"),
            dict(view="prism", spectrum="unknown"),
            dict(view="prism", planet="TRAPPIST-1 e"),
            dict(view="prism", planet="WASP-39 b", spectrum="lhs-475-g395h"),
            dict(view="prism", spectrum="wasp-39-prism", spectrum_csv=""),
            dict(view="prism", within=100),
            dict(view="prism", continuum="cubic"),
            dict(view="prism", bands=[10, 11, 12, 13, 14, 15]),
        ):
            with self.subTest(options=options), self.assertRaises(ValueError):
                render_voyager(**options)

    def test_python_api_rejects_unknown_view(self):
        with self.assertRaisesRegex(
            ValueError, "Choose map, system, gravity, doppler, prism, plot or list"
        ):
            render_voyager(view="unknown")

    def test_viewer_filters_are_reversible_and_font_is_embedded(self):
        with tempfile.TemporaryDirectory() as d, redirect_stdout(StringIO()):
            path = Path(d) / "viewer.html"
            args = [
                "voyager",
                "--planet",
                "TRAPPIST-1 e",
                "--method",
                "TRANSIT",
                "--size",
                "small",
                "--year",
                "2017",
                "--within",
                "100",
                "--out",
                str(path),
            ]
            self.assertEqual(main(args), 0)
            html = path.read_text(encoding="utf-8")
        config = payload(html)
        self.assertEqual(
            config["initial"],
            {
                "planet": "TRAPPIST-1 e",
                "size": "small",
                "within": 100,
                "method": "Transit",
                "year": 2017,
            },
        )
        source = json.loads(
            (ROOT / "src/starweave/static/voyager-data.json").read_bytes()
        )
        self.assertTrue(config["data"] == source)
        self.assertTrue("url(data:font/woff2;base64," in html)
        self.assertTrue("SIL OPEN FONT LICENSE" in html)
        self.assertFalse("./inter.woff2" in html)

    def test_distant_planet_opens_beyond_default_range(self):
        config = payload(render_voyager(planet="Kepler-6 b"))
        distance = query_voyager(planet="Kepler-6 b")["rows"][0][-1]
        self.assertGreaterEqual(config["initial"]["within"], distance)

    def test_archive_text_stays_outside_the_hashed_module(self):
        # Exercise the embedding boundary even if a future archive includes
        # characters with special meaning to the HTML parser.
        name = "World </script><script>throw 42</script>"
        asset = voyager._asset
        data = json.loads(asset("voyager-data.json"))
        data["rows"][0][0] = name

        def changed(filename):
            return (
                json.dumps(data) if filename == "voyager-data.json" else asset(filename)
            )

        with patch.object(voyager, "_asset", changed):
            html = render_voyager(planet=name)
        self.assertEqual(payload(html)["initial"]["planet"], name)
        self.assertEqual(html.count("<script"), 2)
        script = html.split('<script type="module">', 1)[1].split("</script>", 1)[0]
        digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
        self.assertTrue(f"script-src 'sha256-{digest}'" in html)
        self.assertFalse(re.search(r"^(import|export)\s", script, re.M))

    def test_download_matches_installed_viewer(self):
        with zipfile.ZipFile(ROOT / "examples" / "voyager.zip") as archive:
            self.assertCountEqual(
                archive.namelist(),
                [
                    "Voyager.html",
                    "Catalogue.md",
                    "Doppler data.md",
                    "Prism data.md",
                    "LICENSE.txt",
                    "Inter-LICENSE.txt",
                ],
            )
            self.assertTrue(
                archive.read("Voyager.html") == render_voyager().encode(),
                "Run PYTHONPATH=src python3 scripts/build_voyager_demo.py",
            )
            self.assertEqual(
                archive.read("LICENSE.txt"), (ROOT / "LICENSE").read_bytes()
            )
            docs = (
                (ROOT / "docs/voyager-data.md")
                .read_bytes()
                .replace(
                    b"](../",
                    b"](https://github.com/Sebby1770/starweave/blob/main/",
                )
            )
            self.assertEqual(archive.read("Catalogue.md"), docs)
            self.assertEqual(
                archive.read("Prism data.md"),
                (ROOT / "docs/prism-data.md")
                .read_bytes()
                .replace(
                    b"](../", b"](https://github.com/Sebby1770/starweave/blob/main/"
                ),
            )

            self.assertIn(b"SIL OPEN FONT LICENSE", archive.read("Inter-LICENSE.txt"))
