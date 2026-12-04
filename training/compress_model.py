"""Compress text with a trained keep/drop model.

    python training/compress_model.py --model training/out --rate 0.6 < prompt.md

compress(text, model, rate) keeps the top `rate` share of words by keep
probability, in their original order, and never drops:
  - any word that carries a must-never-change item (common.invariants),
  - any word inside backticks or quotes,
  - list and heading markers at the start of a line.
Fenced code blocks (``` or ~~~) are copied verbatim. Line breaks are kept.
"""
from __future__ import annotations

import argparse
import math
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "scripts"))

from common import FENCE, invariant_spans  # noqa: E402

SINGLE_QUOTED = re.compile(r"(?<!\w)'[^'\n]+'(?!\w)")
MARKER = re.compile(r"^(?:[-*+\u2022>#]+|\d+[.)]|[a-z][.)]|\(\w+\))$")
WORD = re.compile(r"\S+")


class KeepDropModel:
    """A token-classification checkpoint that scores each word's keep probability."""

    def __init__(self, path: str, device: str | None = None, max_length: int = 512, stride: int = 128):
        import torch
        from transformers import AutoModelForTokenClassification, AutoTokenizer

        self.torch = torch
        self.tokenizer = AutoTokenizer.from_pretrained(path)
        self.model = AutoModelForTokenClassification.from_pretrained(path)
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.model.to(self.device).eval()
        self.max_length, self.stride = max_length, stride

    def keep_probs(self, words: list[str]) -> list[float]:
        """Probability of label 1 (keep) per word, averaged over overlapping windows."""
        if not words:
            return []
        torch = self.torch
        enc = self.tokenizer(
            words,
            is_split_into_words=True,
            truncation=True,
            max_length=self.max_length,
            stride=self.stride,
            return_overflowing_tokens=True,
            return_offsets_mapping=True,
            padding=True,
            return_tensors="pt",
        )
        word_ids = [enc.word_ids(i) for i in range(enc["input_ids"].shape[0])]
        offsets = enc["offset_mapping"].tolist()
        inputs = {k: v.to(self.device) for k, v in enc.items()
                  if k in ("input_ids", "attention_mask", "token_type_ids")}
        with torch.no_grad():
            probs = torch.softmax(self.model(**inputs).logits, dim=-1)[..., 1].cpu().tolist()
        total = [0.0] * len(words)
        seen = [0] * len(words)
        for w_ids, offs, p in zip(word_ids, offsets, probs):
            prev = None
            for t, wid in enumerate(w_ids):
                if wid is not None and wid != prev and not (prev is None and offs[t][0] != 0):
                    total[wid] += p[t]
                    seen[wid] += 1
                prev = wid
        # A word never scored (cut at a window edge) gets a neutral 0.5.
        return [total[i] / seen[i] if seen[i] else 0.5 for i in range(len(words))]


def load(path: str, **kwargs) -> KeepDropModel:
    return KeepDropModel(path, **kwargs)


def _word_spans(text: str) -> list[tuple[int, int, str]]:
    return [(m.start(), m.end(), m.group(0)) for m in WORD.finditer(text)]


def forced_indices(text: str) -> set[int]:
    """Indices of words in text.split() that must be kept."""
    spans = [(s.start, s.end) for s in invariant_spans(text)]
    spans += [(m.start(), m.end()) for m in SINGLE_QUOTED.finditer(text)]
    forced: set[int] = set()
    prev_end = 0
    for i, (start, end, tok) in enumerate(_word_spans(text)):
        if any(start < e and s < end for s, e in spans):
            forced.add(i)
        elif MARKER.match(tok) and (i == 0 or "\n" in text[prev_end:start]):
            forced.add(i)
        prev_end = end
    return forced


def select(probs: list[float], rate: float, forced: set[int]) -> list[int]:
    """Keep labels: all forced words, then the most probable others until rate is met."""
    n = len(probs)
    k = max(len(forced), min(n, math.ceil(rate * n)))
    keep = set(forced)
    for i in sorted((i for i in range(n) if i not in forced), key=lambda i: -probs[i]):
        if len(keep) >= k:
            break
        keep.add(i)
    return [1 if i in keep else 0 for i in range(n)]


def compress_words(words: list[str], model: KeepDropModel, rate: float = 0.6) -> list[int]:
    """Keep/drop labels for pre-split words (no fence handling)."""
    return select(model.keep_probs(words), rate, forced_indices(" ".join(words)))


def _compress_prose(text: str, model: KeepDropModel, rate: float) -> str:
    spans = _word_spans(text)
    if not spans:
        return text
    labels = select(model.keep_probs([w for _, _, w in spans]), rate, forced_indices(text))
    out: list[str] = []
    cursor = 0
    line_words: list[str] = []
    for (start, end, word), keep in zip(spans, labels):
        gap = text[cursor:start]
        if "\n" in gap:
            if line_words:
                out.append(" ".join(line_words))
                line_words = []
            # Keep the newlines and the next line's indentation.
            out.append(gap[gap.index("\n"):])
        elif cursor == 0:
            out.append(gap)
        if keep:
            line_words.append(word)
        cursor = end
    if line_words:
        out.append(" ".join(line_words))
    out.append(text[cursor:])
    return "".join(out)


def compress(text: str, model: KeepDropModel | str, rate: float = 0.6) -> str:
    """Compress prose with the model; fenced code blocks pass through unchanged."""
    if isinstance(model, str):
        model = load(model)
    pieces: list[str] = []
    cursor = 0
    for m in FENCE.finditer(text):
        pieces.append(_compress_prose(text[cursor : m.start()], model, rate))
        pieces.append(m.group(0))
        cursor = m.end()
    pieces.append(_compress_prose(text[cursor:], model, rate))
    return "".join(pieces)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "out"))
    ap.add_argument("--rate", type=float, default=0.6, help="share of prose words to keep (0-1)")
    ap.add_argument("file", nargs="?", help="input file (default: stdin)")
    args = ap.parse_args(argv)
    if args.file:
        with open(args.file, encoding="utf-8") as f:
            text = f.read()
    else:
        text = sys.stdin.read()
    sys.stdout.write(compress(text, load(args.model), args.rate))
    return 0


if __name__ == "__main__":
    sys.exit(main())
