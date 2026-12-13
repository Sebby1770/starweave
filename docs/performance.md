# Render and cache performance

Run the standard-library benchmark from the repository root. Each invocation
writes a single JSON document to standard output.

```sh
PYTHONPATH=src python3 scripts/benchmark.py > benchmark.json
PYTHONPATH=src python3 scripts/benchmark.py --seed "Solstice" --samples 100 --hits 2000
```

The report includes the Python version, platform, Starweave version, render
inputs, UTF-8 SVG byte count and full SVG SHA-256 for each workload. Compare
the hashes first when measuring a code change. An unexpected difference
means the two runs produced different files. The generator version is part
of the SVG metadata, so a release change can also change the digest.

## Sample run

One run of the first command on an Apple M4 Pro, macOS 27.2.1 arm64,
CPython 3.13.5, Starweave 2.0.0. Each case used the seed `Vesper Ridge`, the
`aurora` palette, a 1600 × 1000 canvas, three planets and no title.

| Workload | SVG bytes | Miss median | Miss p95 | Hit median¹ | Hit p95¹ |
| --- | ---: | ---: | ---: | ---: | ---: |
| Classic, 900 stars | 85,108 | 1.863 ms | 1.986 ms | 147 ns | 158 ns |
| Frontier, 900 stars | 221,748 | 4.977 ms | 5.175 ms | 141 ns | 151 ns |
| Tidal, 900 stars | 265,525 | 7.687 ms | 10.420 ms | 143 ns | 170 ns |
| Metropolis, 900 stars | 114,606 | 3.075 ms | 3.306 ms | 141 ns | 158 ns |
| Frontier, 5,000 stars, animated | 527,835 | 10.398 ms | 10.586 ms | 141 ns | 148 ns |

¹ Hit statistics summarize 30 **batch averages** of 1,000 sequential lookups
each. Per-call tail latency cannot be inferred from these values.

The more detailed Frontier scene produced a larger file and took longer to
generate than Classic in this run. The dense case changes both motion and
star count, so the difference cannot be attributed to either setting alone.
The cache returns a reference to immutable bytes, which explains why the
median hit times were similar across these file sizes.

## Measurement boundaries

1. Render once to warm imports and obtain reference bytes. Precompute the
   recipe key. Neither operation enters the timings.
2. Start each of 30 samples with an empty `RenderCache` sized for one result.
   Time a miss using `perf_counter_ns()`, including `render_poster`, UTF-8
   encoding and insertion. The interpreter stays running.
3. Immediately time one batch of hits for the same key, including Python
   loop overhead. Check the miss result, hit count and last hit against the
   reference outside the timed sections. A mismatch fails the benchmark.
4. Report the median and nearest-rank 95th percentile across samples.

This microbenchmark excludes HTTP, request validation, JSON response assembly,
concurrent requests, browser painting and animation playback. Studio caches
complete responses, so its memory use per item also differs from raw SVG size.
For comparisons, keep hardware, Python, workload and system load consistent.
Repeat runs and inspect the spread. CI has no latency thresholds.
