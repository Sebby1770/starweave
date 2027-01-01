"""Static packaging and cross-runtime stability, without downloading the runtime."""

from __future__ import annotations

import hashlib
import importlib.util
import math
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from starweave import RenderOptions, World
from starweave.layers import Attractor, _attractor_sin
from starweave.svg import SvgDoc

# The builder is a repository tool, deliberately absent from the installed CLI.
script = Path(__file__).resolve().parents[1] / "scripts" / "build_site.py"
spec = importlib.util.spec_from_file_location("build_site", script)
assert spec and spec.loader
build_site = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build_site)


class SiteBuildTests(unittest.TestCase):
    def test_offline_build_verifies_cached_contents(self):
        digest = hashlib.sha256(b"expected").digest()
        with (
            tempfile.TemporaryDirectory() as temp,
            patch.object(build_site, "CACHE", Path(temp)),
        ):
            with self.assertRaisesRegex(SystemExit, "Missing"):
                build_site.fetch("local", "", digest, offline=True)
            local = Path(temp, "local")
            local.write_bytes(b"unexpected")
            with self.assertRaisesRegex(SystemExit, "Integrity check failed"):
                build_site.fetch("local", "", digest, offline=True)
            local.write_bytes(b"expected")
            self.assertEqual(build_site.fetch("local", "", digest, True), b"expected")

    def test_archive_uses_the_same_sources_and_swaps_only_the_transport(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(build_site, "runtime"):
            target = Path(temp)
            build_site.build(target, offline=True)
            sources = build_site.PACKAGE
            system_assets = (
                "icons.js",
                "orrery.css",
                "orrery-art.js",
                "orrery-math.js",
                "orrery-observe.js",
                "orrery-plot.js",
                "orrery-view.js",
            )
            for asset in (
                *system_assets,
                "orrery.js",
                "survey.js",
                "resonance.js",
                "resonance.css",
                *(f"resonance-{name}.js" for name in ("audio", "model", "stage", "lab", "film")),
                "prism.css",
                "prism-data.json",
                *(f"prism-{name}.js" for name in (
                    "art", "engine", "trials", "plot", "panel", "dialogs", "export", "view"
                )),
                "doppler.css",
                "doppler-data.json",
                *(f"doppler-{name}.js" for name in (
                    "compare", "audio", "engine", "stage", "tools", "charts", "panel", "export", "view"
                )),
                "gravity.css",
                *(f"gravity-{name}.js" for name in (
                    "engine", "stage", "data", "runner", "export", "view", "plot", "panel", "sweep"
                )),
                "survey-runner.js",
                "voyager.js",
                "voyager.css",
                "voyager-data.json",
                *(f"voyager-{name}.js" for name in (
                    "art", "catalog", "map", "panel", "plot", "view"
                )),
                "survey.css",
                *(f"survey-{name}.js" for name in (
                    "data", "export", "forecast", "panel", "plots", "samples", "search", "star", "view"
                )),
                "index.html",
                "app.js",
                "studio.css",
                "cinema.css",
                "cinema.js",
                "video.js",
                "timeline.js",
                "orbit.css",
                "orbit.js",
                "orbit-export.js",
                "orbit-mesh.js",
                "orbit-map.js",
                "fields-worker.js",
                "planet-fields.js",
                "planet-gl.js",
                "planet-cpu.js",
                "planet-flight.js",
            ):
                self.assertEqual(
                    (target / asset).read_bytes(),
                    (sources / "static" / asset).read_bytes(),
                )
            self.assertIn("new Worker(", (target / "transport.js").read_text())
            self.assertIn("StudioAPI", (target / "renderer.js").read_text())
            archive = target / "starweave.zip"
            with zipfile.ZipFile(archive) as package:
                for asset in (
                    *system_assets,
                    "studio.css",
                    "viewer.txt",
                    "timeline.js",
                    "orbit-viewer.txt",
                    "planet-fields.js",
                    "planet-gl.js",
                    "planet-cpu.js",
                    "planet-flight.js",
                ):
                    self.assertEqual(
                        package.read("starweave/static/" + asset),
                        (sources / "static" / asset).read_bytes(),
                    )
                for module in sources.glob("*.py"):
                    self.assertEqual(
                        package.read("starweave/" + module.name), module.read_bytes()
                    )
            first = archive.read_bytes()
            build_site.build(target, offline=True)
            self.assertEqual(first, archive.read_bytes())


class AttractorPortabilityTests(unittest.TestCase):
    def test_bounded_sine_agrees_with_reference(self):
        # All possible De Jong angles including the cosine phase shift.
        for k in range(-5000, 6572):
            angle = k / 1000
            self.assertAlmostEqual(_attractor_sin(angle), math.sin(angle), delta=2e-15)

    def test_chaotic_trajectory_matches_webassembly(self):
        # This recipe diverged across machine math libraries before the
        # range-reduced polynomial. Pin only the path, excluding metadata.
        seed = "A bright new world"
        world = World.from_seed(seed, "verdant", 8)
        doc = SvgDoc(1440, 900, seed, "fixed")
        Attractor().build(world, doc, RenderOptions())
        self.assertEqual(
            hashlib.sha256(doc.body[0].encode()).hexdigest(),
            "95d576a3ff73906d0817289adee0ce8c29e4675846652de84d7d41b08a4ca2da",
        )
