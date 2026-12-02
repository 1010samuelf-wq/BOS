"""Sort products so sizes of the same thing sit together, smallest first.

Plain A-Z puts '10" Classic Cheesecake' before '8" Carrot Cake' and far from
'9" Classic Cheesecake'. The key here sorts by the name with its size taken
out, then by the size, so every list (the order screens, the tablet, the
website, Products) shows a product's sizes one next to the other.

Each size stays its own product, on purpose: orders, stock, recipes, reports
and the installed tablet app all work per product, so sizes-as-options would
mean changing all of them (and an app update the parked tablets can't get).

web/src/settings/catalogView.ts has the same rules; keep them in step.
"""

from __future__ import annotations

import re

_WORD_SIZES = {
    "small": 1, "sm": 1, "medium": 2, "med": 2, "regular": 2,
    "large": 3, "lg": 3, "xl": 4, "extra large": 4, "family": 5,
}
_INCH = re.compile(r"(\d+(?:\.\d+)?)\s*(?:\"|''|-?\s*inch(?:es)?\b|-?\s*in\b|cm\b)")
_COUNT = re.compile(r"\b(\d+)\s*(?:pc|pcs|piece|pieces|pack|ct)\b")
_WORDS = re.compile(r"\b(" + "|".join(sorted(map(re.escape, _WORD_SIZES), key=len, reverse=True)) + r")\b")
_DOZEN = re.compile(r"\b(half\s+dozen|dozen)\b")


def size_parts(name: str) -> tuple[str, float]:
    """(name without its size, the size as a number; 0 when there's none)."""
    text = (name or "").lower().replace("”", '"').replace("“", '"').replace("″", '"')
    size = 0.0
    m = _INCH.search(text)
    if m:
        size = float(m.group(1))
        text = text[:m.start()] + " " + text[m.end():]
    else:
        m = _COUNT.search(text) or _DOZEN.search(text)
        if m:
            size = 6.0 if m.group(0).startswith("half") else 12.0 if "dozen" in m.group(0) else float(m.group(1))
            text = text[:m.start()] + " " + text[m.end():]
        else:
            m = _WORDS.search(text)
            if m:
                size = float(_WORD_SIZES[m.group(1)])
                text = text[:m.start()] + " " + text[m.end():]
    text = re.sub(r"\(\s*\)", " ", text)            # "(8 inch)" leaves "()"
    text = re.sub(r"[^\w\s&'-]", " ", text)
    text = re.sub(r"\s+", " ", text).strip(" -")
    return text, size


def _natural(text: str) -> tuple:
    """Numbers compared as numbers, so "Cake 9" comes before "Cake 10"."""
    return tuple((0, int(t), "") if t.isdigit() else (1, 0, t) for t in re.split(r"(\d+)", text) if t)


def sort_key(name: str) -> tuple:
    base, size = size_parts(name)
    return _natural(base), size, _natural((name or "").lower())
