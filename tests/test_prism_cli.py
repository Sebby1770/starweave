"""Check that Prism commands preserve their inputs and create replayable reports."""

import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path

from starweave.cli import main
from starweave.prism import MAX_BYTES

BANDS = ["--bands", "3.8", "4.0", "4.2", "4.5", "4.7", "4.9"]
SOURCE = ["--spectrum", "wasp-39-prism"]
CSV = Path(__file__).resolve().parents[1] / "scripts/data/prism/wasp-39-prism.csv"


class PrismCommandTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.output = Path(directory.name) / "report.json"

    def reject(self, *options):
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit) as exc:
            main(["voyager", *options])
        self.assertEqual(exc.exception.code, 2)

    def test_local_and_archive_reports_have_the_same_fit(self):
        for mode in ("flat", "linear"):
            reports = []
            for source in (SOURCE, ["--spectrum-csv", str(CSV)]):
                args = ["voyager", *source, *BANDS, "--out", str(self.output)]
                if mode == "flat":
                    args.extend(["--continuum", "flat"])
                with (
                    self.subTest(mode=mode, source=source),
                    redirect_stdout(StringIO()) as out,
                ):
                    self.assertEqual(main(args), 0)
                    report = json.loads(self.output.read_bytes())
                    self.assertEqual(report["schema"], "starweave.prism.v1")
                    self.assertEqual(report["baseline"], mode)
                    self.assertEqual(report["result"]["counts"], [10, 17, 8])
                    reports.append(report)
                    self.assertEqual(
                        main(["voyager", "--verify-prism", str(self.output)]), 0
                    )
                    self.assertIn("Consistent Prism report", out.getvalue())
            archive, local = reports
            self.assertNotIn("rows", archive)
            self.assertEqual(local["source"], "local")
            self.assertGreater(len(local["rows"]), 35)
            self.assertEqual(local["result"], archive["result"])

    def test_invalid_commands_leave_output_intact(self):
        self.output.write_bytes(b"original")
        for args in (
            SOURCE,
            BANDS,
            [*SOURCE, *BANDS, "--within", "100"],
            [*SOURCE, *BANDS, "--planet", "WASP-39 b"],
            [*SOURCE, *BANDS, "--spectrum-csv", str(CSV)],
            [*SOURCE, *BANDS, "--star-mass", "1"],
            [*SOURCE, *BANDS, "--view", "doppler"],
            [*SOURCE, *BANDS, "--rv-csv", str(CSV)],
            [*SOURCE, *BANDS, "--continuum", "cubic"],
            [*SOURCE, *BANDS[:-1], "nan"],
            [*SOURCE, *BANDS[:-1], "4.2"],
            ["--spectrum", "unknown", *BANDS],
            ["--verify-prism", str(self.output)],
        ):
            with self.subTest(args=args):
                self.reject(*args, "--out", str(self.output))
                self.assertEqual(self.output.read_bytes(), b"original")
        self.reject(*SOURCE, *BANDS, "--out", str(self.output.with_suffix(".csv")))
        self.assertFalse(self.output.with_suffix(".csv").exists())

    def test_verify_checks_report_and_refuses_other_options(self):
        with redirect_stdout(StringIO()):
            main(["voyager", *SOURCE, *BANDS, "--out", str(self.output)])
        for options in (SOURCE, BANDS, ["--verify-gravity", str(self.output)]):
            self.reject("--verify-prism", str(self.output), *options)
        report = json.loads(self.output.read_bytes())
        report["result"]["excess"] += 1
        self.output.write_text(json.dumps(report), encoding="utf-8")
        self.reject("--verify-prism", str(self.output))

    def test_corrupt_oversize_and_aliased_inputs(self):
        source = self.output.with_suffix(".csv")
        for raw in (b"\xff", b" " * (MAX_BYTES + 1), b"malformed"):
            source.write_bytes(raw)
            self.reject(
                "--spectrum-csv", str(source), *BANDS, "--out", str(self.output)
            )
            self.assertFalse(self.output.exists())
        source.write_bytes(CSV.read_bytes())
        self.output.hardlink_to(source)
        self.reject("--spectrum-csv", str(source), *BANDS, "--out", str(self.output))
        self.assertEqual(source.read_bytes(), CSV.read_bytes())
