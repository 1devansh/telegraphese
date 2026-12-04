"""Shared helpers for the keep/drop dataset (standard library only).

- words(): whitespace word split, the unit every label refers to
- is_subsequence() / labels_for(): the deletion-only rule and its word labels
- invariant_spans() / invariants(): the must-never-change check
- check_invariants(): what the compressed text lost, count-aware
- repair_labels(): force keep=1 on every word that carries an invariant item
"""
from __future__ import annotations

import re
from collections import Counter
from typing import Iterable, NamedTuple


# --------------------------------------------------------------------------- words


def words(text: str) -> list[str]:
    """Split on any whitespace, exactly like Python's str.split()."""
    return text.split()


def is_subsequence(compressed_words: Iterable[str], original_words: Iterable[str]) -> bool:
    """True if compressed_words appear in original_words in order (exact match)."""
    it = iter(original_words)
    return all(any(w == o for o in it) for w in compressed_words)


def labels_for(original_words: list[str], compressed_words: list[str]) -> list[int]:
    """Keep (1) / drop (0) label per original word.

    Greedy left-to-right: each compressed word is matched to the earliest unused
    original word that equals it. For a subsequence this always succeeds, and
    applying the labels reproduces compressed_words exactly. Raises ValueError
    when compressed_words is not a subsequence.
    """
    labels: list[int] = []
    j = 0
    for w in original_words:
        if j < len(compressed_words) and w == compressed_words[j]:
            labels.append(1)
            j += 1
        else:
            labels.append(0)
    if j != len(compressed_words):
        raise ValueError(
            f"compressed is not a subsequence of original (matched {j} of {len(compressed_words)} words)"
        )
    return labels


def apply_labels(original_words: list[str], labels: list[int]) -> list[str]:
    return [w for w, k in zip(original_words, labels) if k]


# --------------------------------------------------------------------------- invariants

NEGATIONS = ("not", "no", "never", "without", "none", "nor", "cannot", "neither")
MODALS = (
    "must", "shall", "should", "may", "might", "can", "always", "only", "every", "all",
    "any", "each", "exactly", "unless", "except", "until", "before", "after", "if", "or", "and",
)
PHRASES = ("at least", "at most")

_UNITS = (
    r"ms|s|secs?|seconds?|mins?|minutes?|h|hrs?|hours?|days?|weeks?|months?|years?"
    r"|b|kb|mb|gb|tb|kib|mib|gib|px|rem|em|pt|k|m|km|cm|mm|kg|g|x|tokens?|chars?|characters?|lines?|words?"
)

_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("code", re.compile(r"`[^`\n]+`")),
    ("placeholder", re.compile(r"\{\{[^{}\n]*\}\}")),
    ("var", re.compile(r"\$\{[^{}\n]*\}")),
    ("url", re.compile(r"\b(?:https?|ftp)://[^\s<>\"'`]+[^\s<>\"'`.,;:!?)\]]")),
    ("email", re.compile(r"\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b")),
    ("quote", re.compile(r"\"[^\"\n]+\"|\u201c[^\u201d\n]+\u201d")),
    (
        "path",
        re.compile(
            r"(?<![\w/])(?:~|\.{1,2})?(?:/[\w.@-]+)+/?"  # /a/b, ./a, ~/a
            r"|(?<![\w/])[\w.@-]+(?:/[\w.@-]+)+/?"  # src/lib/x.ts
            r"|\b[A-Za-z]:\\[^\s\"'`]+"  # C:\dir\file
        ),
    ),
    (
        "num",
        re.compile(
            r"(?<![\w.])[$\u20ac\u00a3\u00a5]?\d+(?:[.,]\d+)*(?:\s?%|\s?(?:" + _UNITS + r")\b)?",
            re.IGNORECASE,
        ),
    ),
    ("neg", re.compile(r"n't\b|\b(?:" + "|".join(NEGATIONS) + r")\b", re.IGNORECASE)),
    ("modal", re.compile(r"\b(?:at\s+least|at\s+most|" + "|".join(MODALS) + r")\b", re.IGNORECASE)),
    ("caps", re.compile(r"\b[A-Z][A-Z0-9_]+\b")),
]

_WORD = re.compile(r"\S+")
FENCE = re.compile(r"^[ \t]*(```|~~~)[^\n]*\n.*?(?:^[ \t]*\1[^\n]*$|\Z)", re.MULTILINE | re.DOTALL)
_CAPITALISED = re.compile(r"^[^\w]*([A-Z][a-z][\w'-]*)")
_BULLET = re.compile(r"^(?:[-*+\u2022>#]+|\d+[.)]|[a-z][.)]|\(\w+\))$")


class Span(NamedTuple):
    start: int
    end: int
    kind: str
    value: str


def _normalise(kind: str, raw: str) -> str:
    if kind == "num":
        return re.sub(r"\s+", "", raw).lower()
    if kind == "neg":
        low = raw.lower()
        return "not" if low == "n't" else low
    if kind == "modal":
        return re.sub(r"\s+", " ", raw.lower())
    return raw


def _name_spans(text: str, anywhere: bool) -> list[Span]:
    """Capitalised words (Mixed case like 'Python', 'GitHub') that are not sentence-initial.

    With anywhere=True the position rule is skipped; check_invariants uses that on
    the compressed side, because deleting words can make a name sentence-initial.
    """
    out: list[Span] = []
    prev_end = 0
    prev_word = ""
    for m in _WORD.finditer(text):
        tok = m.group(0)
        initial = (
            not prev_word
            or prev_word[-1] in ".!?:;"
            or "\n" in text[prev_end : m.start()]
            or bool(_BULLET.match(prev_word))
        )
        cm = _CAPITALISED.match(tok)
        if cm and (anywhere or not initial):
            # Strip a trailing possessive or punctuation but keep inner hyphens.
            name = re.sub(r"(?:'s|[^\w])+$", "", cm.group(1))
            if name and not name.isupper():
                out.append(Span(m.start(), m.end(), "name", name))
        prev_end, prev_word = m.end(), tok
    return out


def invariant_spans(text: str, anywhere: bool = False) -> list[Span]:
    """Every must-never-change item in text, with its character span."""
    spans: list[Span] = []
    for kind, pat in _PATTERNS:
        for m in pat.finditer(text):
            spans.append(Span(m.start(), m.end(), kind, _normalise(kind, m.group(0))))
    spans.extend(_name_spans(text, anywhere))
    spans.sort(key=lambda s: (s.start, s.end, s.kind))
    return spans


def invariants(text: str, anywhere: bool = False) -> list[str]:
    """Must-never-change items as 'kind:value' strings, in text order (with repeats)."""
    return [f"{s.kind}:{s.value}" for s in invariant_spans(text, anywhere)]


def invariant_word_indices(text: str) -> set[int]:
    """Indices into text.split() of every word that is (part of) an invariant item
    or lies inside a fenced code block (fences are copied verbatim at inference)."""
    spans = [(s.start, s.end) for s in invariant_spans(text)]
    spans += [(m.start(), m.end()) for m in FENCE.finditer(text)]
    hits: set[int] = set()
    for i, m in enumerate(_WORD.finditer(text)):
        if any(s < m.end() and m.start() < e for s, e in spans):
            hits.add(i)
    return hits


def repair_labels(original: str, labels: list[int]) -> tuple[list[int], int]:
    """Set keep=1 on every word of original that carries an invariant item or sits
    in a fenced code block.

    Returns (repaired labels, number of labels flipped from 0 to 1). The model
    force-keeps these words at inference, so the training labels should agree.
    """
    n = len(words(original))
    if len(labels) != n:
        raise ValueError(f"{len(labels)} labels for {n} words")
    repaired = list(labels)
    flipped = 0
    for i in invariant_word_indices(original):
        if not repaired[i]:
            repaired[i] = 1
            flipped += 1
    return repaired, flipped


def check_invariants(original: str, compressed: str) -> list[str]:
    """Items present in original but missing (or fewer times) in compressed.

    Count-aware: three 'not's in the original need three in the compressed text.
    "n't" and "not" count as the same negation. Names are looked up anywhere in
    the compressed text.
    """
    need = Counter(invariants(original))
    have = Counter(invariants(compressed, anywhere=True))
    missing: list[str] = []
    for item, n in need.items():
        short = n - have.get(item, 0)
        missing.extend([item] * max(0, short))
    return sorted(missing)
