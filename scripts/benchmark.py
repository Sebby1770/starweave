"""Measure SVG production and warm in-process cache lookups, emitting JSON."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import platform
import statistics
from time import perf_counter_ns

from starweave import __version__, render_poster
from starweave.recipe import normalize_recipe, recipe_digest
from starweave.render_cache import RenderCache


def latency(samples: list[float]) -> dict[str, float]:
    """Median and nearest-rank p95, in the units supplied by the caller."""
    p95 = sorted(samples)[math.ceil(len(samples) * 0.95) - 1]
    return {"median": round(statistics.median(samples), 3), "p95": round(p95, 3)}


def measure(inputs: dict, samples: int, hits: int) -> dict:
    def produce() -> bytes:
        return render_poster(**inputs).encode("utf-8")

    key = bytes.fromhex(recipe_digest(normalize_recipe(inputs)))
    expected = produce()  # Untimed warm-up for imports and the reference bytes.
    misses, batches = [], []
    for _ in range(samples):
        cache = RenderCache(max_bytes=len(expected))
        start = perf_counter_ns()
        payload, status = cache.get_or_compute(key, produce)
        misses.append((perf_counter_ns() - start) / 1_000_000)
        if status != "miss" or payload != expected:
            raise RuntimeError("Cold render did not reproduce the reference SVG")

        start = perf_counter_ns()
        for _ in range(hits):
            payload, _status = cache.get_or_compute(key, produce)
        batches.append((perf_counter_ns() - start) / hits)
        if cache.stats()["hits"] != hits or payload != expected:
            raise RuntimeError("Warm cache did not return the reference SVG")

    return {
        "inputs": inputs,
        "svg_bytes": len(expected),
        "svg_sha256": hashlib.sha256(expected).hexdigest(),
        "cold_miss_ms": latency(misses),
        "warm_hit_batch_mean_ns": latency(batches),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", default="Vesper Ridge")
    parser.add_argument("--samples", type=int, default=30, help="Cold/warm pairs per workload")
    parser.add_argument("--hits", type=int, default=1000, help="Lookups per warm batch")
    args = parser.parse_args()
    if args.samples < 1 or args.hits < 1:
        parser.error("--samples and --hits must be positive")

    common = dict(
        seed=args.seed,
        palette="aurora",
        width=1600,
        height=1000,
        planets=3,
        stars=900,
        show_title=False,
        animate=False,
    )
    cases = (
        {**common, "style": "classic"},
        {**common, "style": "frontier"},
        {**common, "style": "tidal"},
        {**common, "style": "metropolis"},
        {**common, "style": "frontier", "stars": 5000, "animate": True},
    )
    print(
        json.dumps(
            {
                "starweave": __version__,
                "python": f"{platform.python_implementation()} {platform.python_version()}",
                "system": platform.platform(),
                "samples": args.samples,
                "hits_per_batch": args.hits,
                "workloads": [measure(case, args.samples, args.hits) for case in cases],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
