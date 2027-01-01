# How Prism measures a spectral band

[Walkthrough](prism.md) · [Data sources and units](prism-data.md) · [Command line](voyager-cli.md#measure-a-spectral-band)

## One estimate, three windows

Each row gives a bin center $x_i$ in micrometers, transit depth $y_i$
and standard error $s_i$ in parts per million. Prism uses weights
$w_i = 1/s_i^2$. It places the bin in a window if the center falls
between the two inclusive endpoints. Each of the three windows needs
at least two bins. Other bins do not affect the fit.

| Preset | Left reference | Band | Right reference |
| --- | ---: | ---: | ---: |
| Carbon dioxide | 3.75–3.96 | 4.22–4.46 | 4.55–4.75 |
| Sulfur dioxide | 3.90–3.99 | 4.01–4.10 | 4.11–4.16 |
| Water vapor | 1.12–1.28 | 1.34–1.48 | 1.55–1.66 |
| Reference region | 3.00–3.12 | 3.20–3.40 | 3.55–3.70 |

These are Starweave’s exploratory choices. In particular, the
reference region around 3.3 µm need not be flat. Neither that region
nor the purple side windows are guaranteed to be free of absorption.

Write $C$ for the union of the two reference windows and $B$ for the
middle band. Let $W_G$ be the total weight in group $G$ and use bars
for weighted means. Only the reference points enter the fitted line.

$$
S_{xx}=\sum_{i\in C}w_i(x_i-\bar x_C)^2,\quad
b=\frac{\sum_{i\in C}w_i(x_i-\bar x_C)(y_i-\bar y_C)}{S_{xx}}
$$

The prediction at $x$ is $\bar y_C + b(x-\bar x_C)$. The stored
`level` evaluates this line at the midpoint of the band **boundaries**.
To measure excess depth, evaluate it at the weighted mean wavelength
of the **observations** inside that band. These can differ, especially
with gaps and uneven uncertainty.

$$
\Delta=\bar y_B-\bar y_C-b(\bar x_B-\bar x_C),\qquad
s_\Delta^2=\frac{1}{W_B}+\frac{1}{W_C}+\frac{(\bar x_B-\bar x_C)^2}{S_{xx}}
$$

Centering the fit makes slope and intercept uncorrelated at the reference
mean. The three variance terms come from the measured band, the reference
mean and the slope. For a flat continuum set the slope to zero and drop
the last term. Both calculations assume fixed windows, correctly
specified independent bin uncertainties and an adequate continuum.
They omit stellar variability, instrument systematics, overlapping
features and uncertainty from choosing a model.

## What the noise experiment simulates

A simple question is how often a featureless spectrum could give an
absolute contrast-to-error ratio at least as large as the observed one.
Prism asks this twice on each of 4,096 synthetic spectra.

1. Compute the ratio using the selected windows alone.
2. Keep the largest absolute ratio among those windows and translations
   of the whole three-window pattern. The grid has 33 equally spaced
   candidate offsets from the first to last possible placement over
   the measured span. Reject underpopulated placements and deduplicate
   identical bin assignments. The original windows always participate.

The second event contains the first. The thresholds in both columns
come from the selected band. The grid describes one particular search
and cannot correct for arbitrary choices of windows, sources or models.

### Preserving dependence between overlapping fits

For fixed windows, the estimate is linear in the bin depths. A unit
normal noise draw $z_i$ changes bin $i$ by $s_i z_i$. To get the
resulting signed contrast divided by its nominal error, sum $q_i z_i$
over all bins. The [browser estimator](../src/starweave/static/prism-engine.js)
computes each coefficient directly.

- Band bins use $q_i = 1/(s_i W_B s_\Delta)$.
- Reference bins use
  $q_i = -[1/W_C + (\bar x_B-\bar x_C)(x_i-\bar x_C)/S_{xx}]/(s_i s_\Delta)$.
  The flat model drops the slope term.
- All other coefficients are zero. A featureless line matching the
  baseline model cancels exactly, so the simulation needs only noise.

The independent model uses unit normal draws. The correlated model
starts at unit variance and sets
$z_i = \rho z_{i-1}+\sqrt{1-\rho^2}\,u_i$ for subsequent bins, using
independent normal innovations $u_i$ and $\rho=0.6$. The correlation
uses row adjacency even across instrument gaps. This illustrative
stress test keeps the nominal independent-error denominator fixed.

The [simulator](../src/starweave/static/prism-trials.js) propagates these
coefficients backwards into innovation coordinates. Modified Gram–Schmidt
then projects all placements onto a shared orthonormal basis. A single
trial draws at most 34 normal variates, even for a 5,000-bin upload.
This preserves the covariance of overlapping fits. Drawing each
placement independently would destroy that dependence. The pseudorandom
sequence uses xorshift32 seeded with 392023 and a Box–Muller transform.

The two-sided counts have resolution 1/4,096. A zero count says only
that the simulation saw no exceedance. The gas labels come from
[prior spectroscopy](prism-data.md), so these trials should not be
interpreted as independent discovery evidence.

## Check the implementation

```sh
PYTHONPATH=src python3 -m starweave voyager --verify-prism examples/prism.json
node tests/browser/prism-engine.js
node scripts/validate_prism.mjs
```

The [numerical test](../tests/browser/prism-engine.js) perturbs each
bin by its stated error and checks the predicted coefficient. It also
compares projected inner products with a dense covariance calculation,
checks that each scan maximum is at least the fixed-band statistic,
and tests rejection of altered measurements.

The [validation script](../scripts/validate_prism.mjs) measures every
supported preset using both continuum models on the bundled rows and
the reimported CSVs. It sends all 48 reports to the independent
[Python implementation](../src/starweave/prism.py), which uses centered
weighted sums with `math.fsum`. Python checks group counts exactly and
compares level, slope, excess and uncertainty with a relative tolerance
of 10⁻⁸ or an absolute tolerance of 10⁻⁶. It reloads archive rows by
source ID. A local report supplies its own rows. Verification checks
the measurement calculation, leaving data authenticity, window selection
and atmospheric interpretation to the reader.
