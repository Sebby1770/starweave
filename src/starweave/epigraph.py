"""Deterministic 6–10 word epigraphs from a seed's own RNG stream.

The word banks and templates live here so the Title layer can draw a faint
line under the poster title without touching any other named stream.
``compose(rng)`` is the only public generator; pass ``world.stream("epigraph")``.
"""

from __future__ import annotations

import random
import re

_DET = (
    "the",
    "a",
    "this",
    "every",
    "one",
    "each",
)
_ADJ = (
    "quiet",
    "hollow",
    "gilded",
    "frozen",
    "distant",
    "silent",
    "ember",
    "lunar",
    "tidal",
    "forgotten",
    "patient",
    "veiled",
    "restless",
    "sunken",
    "luminous",
    "wandering",
    "fractured",
    "drifting",
    "echoing",
    "ancient",
    "silver",
    "hidden",
)
_NOUN = (
    "harbor",
    "meridian",
    "lantern",
    "threshold",
    "lattice",
    "shore",
    "orbit",
    "verge",
    "archive",
    "loom",
    "crown",
    "spindle",
    "cradle",
    "atlas",
    "anchor",
    "furnace",
    "horizon",
    "reliquary",
    "garden",
    "signal",
)
_VERB = (
    "waits",
    "holds",
    "drifts",
    "remembers",
    "keeps",
    "listens",
    "burns",
    "settles",
    "turns",
    "lingers",
    "unfolds",
    "watches",
    "gathers",
    "returns",
)
_PREP = (
    "beyond",
    "beneath",
    "across",
    "toward",
    "among",
    "after",
    "before",
    "inside",
    "along",
    "under",
)
_ADV = (
    "still",
    "slowly",
    "always",
    "barely",
    "forever",
    "softly",
    "quietly",
    "again",
)

_BANKS: dict[str, tuple[str, ...]] = {
    "det": _DET,
    "adj": _ADJ,
    "noun": _NOUN,
    "verb": _VERB,
    "prep": _PREP,
    "adv": _ADV,
}

#: Templates keyed by exact word count (6–10). Placeholders match ``_BANKS``.
_TEMPLATES: dict[int, tuple[str, ...]] = {
    6: (
        "{det} {adj} {noun} {verb} {prep} {noun}",
        "{adj} {noun} {verb} {prep} {adj} {noun}",
        "{det} {noun} {verb} {prep} {adj} {noun}",
    ),
    7: (
        "{det} {adj} {noun} {verb} {prep} {det} {noun}",
        "{adj} {noun} {verb} {prep} {det} {adj} {noun}",
        "{det} {adj} {noun} {adv} {verb} {prep} {noun}",
    ),
    8: (
        "{det} {adj} {noun} {adv} {verb} {prep} {det} {noun}",
        "we {verb} {det} {adj} {noun} {prep} {det} {noun}",
        "{adv} {det} {adj} {noun} {verb} {prep} {det} {noun}",
    ),
    9: (
        "{prep} {det} {adj} {noun} {det} {adj} {noun} {verb} {adv}",
        "{det} {adj} {noun} {verb} {prep} {det} {adj} {noun} {adv}",
        "we {adv} {verb} {det} {adj} {noun} {prep} {det} {noun}",
    ),
    10: (
        "we {adv} {verb} {det} {adj} {noun} {prep} {det} {adj} {noun}",
        "{prep} {det} {adj} {noun} {det} {adj} {noun} {verb} {adv} on",
        "{prep} {det} {adj} {noun} we {adv} {verb} {det} {adj} {noun}",
    ),
}

_SLOT = re.compile(r"\{(\w+)\}")


def _fill(template: str, rng: random.Random) -> str:
    def repl(match: re.Match[str]) -> str:
        bank = _BANKS[match.group(1)]
        return rng.choice(bank)

    return _SLOT.sub(repl, template)


def compose(rng: random.Random) -> str:
    """Return a deterministic 6–10 word epigraph from ``rng``."""

    n = rng.randint(6, 10)
    template = rng.choice(_TEMPLATES[n])
    line = _fill(template, rng)
    return " ".join(line.split())


def word_count(text: str) -> int:
    return len(text.split())
