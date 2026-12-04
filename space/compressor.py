"""Keep/drop prompt compression with a token-classification model.

Each whitespace-separated word gets a keep probability from the model (label 1 =
keep, scored on the word's first sub-token). The top `ceil(rate * n)` words are
kept in their original order, plus every word that carries a must-never-change
item. Fenced code blocks are copied verbatim, and newlines and indentation are
preserved.

Everything except KeepDropModel uses the standard library only, so the pure
parts can be tested without torch or transformers installed.
"""
from __future__ import annotations

import json
import math
import os
import re
import threading
from typing import Callable, NamedTuple, Sequence

# --------------------------------------------------------------------------- invariants

NEGATIONS = ("not", "no", "never", "without", "none", "nor", "cannot", "neither")
MODALS = (
    "must", "shall", "should", "may", "might", "can", "always", "only", "every", "all",
    "any", "each", "exactly", "unless", "except", "until", "before", "after", "if", "or", "and",
)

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

WORD = re.compile(r"\S+")
FENCE = re.compile(r"^[ \t]*(```|~~~)[^\n]*\n.*?(?:^[ \t]*\1[^\n]*$|\Z)", re.MULTILINE | re.DOTALL)
SINGLE_QUOTED = re.compile(r"(?<!\w)'[^'\n]+'(?!\w)")
MARKER = re.compile(r"^(?:[-*+\u2022>#]+|\d+[.)]|[a-z][.)]|\(\w+\))$")
_CAPITALISED = re.compile(r"^[^\w]*([A-Z][a-z][\w'-]*)")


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
    """Capitalised words (like 'Python', 'GitHub') that are not sentence-initial."""
    out: list[Span] = []
    prev_end = 0
    prev_word = ""
    for m in WORD.finditer(text):
        tok = m.group(0)
        initial = (
            not prev_word
            or prev_word[-1] in ".!?:;"
            or "\n" in text[prev_end : m.start()]
            or bool(MARKER.match(prev_word))
        )
        cm = _CAPITALISED.match(tok)
        if cm and (anywhere or not initial):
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


# --------------------------------------------------------------------------- pure steps


def word_spans(text: str) -> list[tuple[int, int, str]]:
    """(start, end, word) for every whitespace-separated word, like str.split()."""
    return [(m.start(), m.end(), m.group(0)) for m in WORD.finditer(text)]


def forced_indices(text: str) -> set[int]:
    """Indices of words in text.split() that must be kept.

    A word is forced when it overlaps an invariant item or a single-quoted string,
    or when it is a list or heading marker at the start of a line.
    """
    spans = [(s.start, s.end) for s in invariant_spans(text)]
    spans += [(m.start(), m.end()) for m in SINGLE_QUOTED.finditer(text)]
    forced: set[int] = set()
    prev_end = 0
    for i, (start, end, tok) in enumerate(word_spans(text)):
        if any(start < e and s < end for s, e in spans):
            forced.add(i)
        elif MARKER.match(tok) and (i == 0 or "\n" in text[prev_end:start]):
            forced.add(i)
        prev_end = end
    return forced


def select(probs: Sequence[float], rate: float, forced: set[int]) -> list[int]:
    """Keep labels: all forced words, then the most probable others until
    ceil(rate * n) words are kept. Ties go to the earlier word."""
    n = len(probs)
    k = max(len(forced), min(n, math.ceil(rate * n)))
    keep = set(forced)
    for i in sorted((i for i in range(n) if i not in forced), key=lambda i: (-probs[i], i)):
        if len(keep) >= k:
            break
        keep.add(i)
    return [1 if i in keep else 0 for i in range(n)]


def reassemble(text: str, labels: Sequence[int]) -> str:
    """Rebuild text from keep labels, one per word of text.split().

    Whitespace before the first word is kept. A kept word is emitted with the
    whitespace that followed it. A dropped word is removed with its trailing
    whitespace, except that any line break in that whitespace (and the next
    line's indentation) is kept, so line structure survives. Spaces left
    dangling at the end of a line are trimmed.
    """
    spans = word_spans(text)
    if len(labels) != len(spans):
        raise ValueError(f"{len(labels)} labels for {len(spans)} words")
    if not spans:
        return text
    out: list[str] = [text[: spans[0][0]]]
    for i, ((start, end, word), keep) in enumerate(zip(spans, labels)):
        tail = text[end : spans[i + 1][0]] if i + 1 < len(spans) else text[end:]
        if keep:
            out.append(word + tail)
            continue
        nl = tail.find("\n")
        if nl >= 0 or i + 1 == len(spans):
            _trim_line_end(out)
            out.append(tail[nl:] if nl >= 0 else tail)
    return "".join(out)


def _trim_line_end(out: list[str]) -> None:
    """Strip spaces and tabs at the end of the output built so far. Line breaks
    stay; a line whose words were all dropped loses only its indentation."""
    while out:
        stripped = out[-1].rstrip(" \t")
        if stripped:
            out[-1] = stripped
            return
        out.pop()


def split_fences(text: str) -> list[tuple[bool, str]]:
    """Split text into (is_code, piece) parts; fenced code blocks are is_code=True."""
    parts: list[tuple[bool, str]] = []
    cursor = 0
    for m in FENCE.finditer(text):
        if m.start() > cursor:
            parts.append((False, text[cursor : m.start()]))
        parts.append((True, m.group(0)))
        cursor = m.end()
    if cursor < len(text):
        parts.append((False, text[cursor:]))
    return parts


class Result(NamedTuple):
    compressed: str
    kept: int
    total: int


ScoreFn = Callable[[list[list[str]]], list[list[float]]]


def compress_texts(texts: Sequence[str], score: ScoreFn, rate: float = 0.6) -> list[Result]:
    """Compress many texts with one call to score().

    score() takes a list of word lists and returns keep probabilities for each.
    Words inside fenced code blocks are never scored and count as kept.
    kept and total are word counts over the whole text, fences included.
    """
    plans: list[list[tuple[bool, str]]] = [split_fences(t) for t in texts]
    batch: list[list[str]] = []
    for parts in plans:
        for is_code, piece in parts:
            if not is_code:
                ws = [w for _, _, w in word_spans(piece)]
                if ws:
                    batch.append(ws)
    probs = iter(score(batch) if batch else [])

    results: list[Result] = []
    for text, parts in zip(texts, plans):
        pieces: list[str] = []
        kept = total = 0
        for is_code, piece in parts:
            n = len(word_spans(piece))
            total += n
            if is_code or n == 0:
                pieces.append(piece)
                kept += n
                continue
            labels = select(next(probs), rate, forced_indices(piece))
            kept += sum(labels)
            pieces.append(reassemble(piece, labels))
        results.append(Result("".join(pieces), kept, total))
    return results


# --------------------------------------------------------------------------- model


def _read_settings(model_id: str) -> dict:
    """max_length and stride from telegraphese.json (local folder or Hub repo)."""
    settings = {"max_length": 512, "stride": 128}
    path = os.path.join(model_id, "telegraphese.json")
    try:
        if not os.path.isfile(path):
            from huggingface_hub import hf_hub_download

            path = hf_hub_download(model_id, "telegraphese.json")
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        for key in settings:
            if isinstance(data.get(key), int):
                settings[key] = data[key]
    except Exception:  # missing file or offline: fall back to the training defaults
        pass
    return settings


class KeepDropModel:
    """A token-classification checkpoint that scores each word's keep probability."""

    def __init__(self, model_id: str, window_batch: int = 16):
        import torch
        from transformers import AutoModelForTokenClassification, AutoTokenizer

        torch.set_num_threads(max(1, os.cpu_count() or 1))
        torch.set_grad_enabled(False)
        self.torch = torch
        self.tokenizer = AutoTokenizer.from_pretrained(model_id)
        if not self.tokenizer.is_fast:
            raise RuntimeError("a fast tokenizer is required (word_ids and offsets)")
        self.model = AutoModelForTokenClassification.from_pretrained(model_id)
        self.model.eval()
        settings = _read_settings(model_id)
        self.max_length = settings["max_length"]
        self.stride = settings["stride"]
        self.window_batch = window_batch
        self._lock = threading.Lock()

    def keep_probs(self, batch: list[list[str]]) -> list[list[float]]:
        """Probability of label 1 (keep) per word, for each word list in batch.

        Long word lists are split into overlapping windows; a word scored in
        several windows gets the mean. Only a word's first sub-token is used.
        """
        if not batch:
            return []
        torch = self.torch
        enc = self.tokenizer(
            batch,
            is_split_into_words=True,
            truncation=True,
            max_length=self.max_length,
            stride=self.stride,
            return_overflowing_tokens=True,
            return_offsets_mapping=True,
            padding=True,
            return_tensors="pt",
        )
        n_windows = enc["input_ids"].shape[0]
        sample_of = enc["overflow_to_sample_mapping"].tolist()
        offsets = enc["offset_mapping"].tolist()
        names = [k for k in ("input_ids", "attention_mask", "token_type_ids") if k in enc]

        probs: list[list[float]] = []
        with self._lock, torch.inference_mode():
            for lo in range(0, n_windows, self.window_batch):
                inputs = {k: enc[k][lo : lo + self.window_batch] for k in names}
                logits = self.model(**inputs).logits
                probs.extend(torch.softmax(logits, dim=-1)[..., 1].tolist())

        totals = [[0.0] * len(ws) for ws in batch]
        seen = [[0] * len(ws) for ws in batch]
        for w in range(n_windows):
            s = sample_of[w]
            prev = None
            for t, wid in enumerate(enc.word_ids(w)):
                first = wid is not None and wid != prev and not (prev is None and offsets[w][t][0] != 0)
                if first:
                    totals[s][wid] += probs[w][t]
                    seen[s][wid] += 1
                prev = wid
        # A word never scored (cut at a window edge) gets a neutral 0.5.
        return [
            [tot[i] / cnt[i] if cnt[i] else 0.5 for i in range(len(tot))]
            for tot, cnt in zip(totals, seen)
        ]

    def compress(self, texts: Sequence[str], rate: float = 0.6) -> list[Result]:
        return compress_texts(texts, self.keep_probs, rate)
