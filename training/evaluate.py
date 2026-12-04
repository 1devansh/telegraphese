"""Score the keep/drop model and the baselines on the held-out test split.

    python training/evaluate.py --model training/out [--data training/data] [--rate 0.6] [--write]
    python training/evaluate.py --baselines-only      # no ML libraries needed

Metrics per method, on the same originals:
  token F1       F1 of the keep class against the gold word labels
  keep ratio     mean share of words kept (lower = more compression)
  invariant loss share of records where check_invariants reports anything missing
                 (items the gold labels also drop on the space-joined words are
                 line-break artefacts and are ignored; see score())
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "scripts"))

from common import apply_labels, check_invariants  # noqa: E402

FILLER = {"please", "kindly", "just", "really", "very", "basically", "actually", "simply", "quite"}
ARTICLES = {"a", "an", "the"}


def load_split(path: str) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def keep_all(words: list[str]) -> list[int]:
    return [1] * len(words)


def rules(words: list[str]) -> list[int]:
    """Rough port of the site's rules compressor: drop bare filler words and articles."""
    drop = FILLER | ARTICLES
    return [0 if w.lower() in drop else 1 for w in words]


def f1(gold: list[int], pred: list[int]) -> tuple[int, int, int]:
    tp = sum(1 for g, p in zip(gold, pred) if g and p)
    fp = sum(1 for g, p in zip(gold, pred) if not g and p)
    fn = sum(1 for g, p in zip(gold, pred) if g and not p)
    return tp, fp, fn


def score(records: list[dict], labeller) -> dict:
    tp = fp = fn = 0
    ratios: list[float] = []
    lossy = 0
    missing: list[list[str]] = []
    for r in records:
        words, gold = r["words"], r["labels"]
        pred = labeller(words)
        a, b, c = f1(gold, pred)
        tp, fp, fn = tp + a, fp + b, fn + c
        ratios.append(sum(pred) / max(1, len(words)))
        text = " ".join(words)
        # Gold labels are repaired, so on the real text they lose nothing. The splits
        # store words without line breaks, though, and the space-joined text can show
        # false losses: a line-initial word reads as a mid-sentence "name", and
        # backticks from separate lines pair up into new code spans. Items the gold
        # compression also "misses" on this joined text are those artefacts.
        artefacts = Counter(check_invariants(text, " ".join(apply_labels(words, gold))))
        found = Counter(check_invariants(text, " ".join(apply_labels(words, pred))))
        lost = sorted((found - artefacts).elements())
        missing.append(lost)
        if lost:
            lossy += 1
    precision = tp / max(1, tp + fp)
    recall = tp / max(1, tp + fn)
    return {
        "f1": 2 * precision * recall / max(1e-9, precision + recall),
        "keep": sum(ratios) / max(1, len(ratios)),
        "loss": lossy / max(1, len(records)),
        "lossy": lossy,
        "missing": missing,
    }


def table(results: dict[str, dict], n: int) -> str:
    lines = [
        f"Test records: {n}",
        "",
        "| Method | Token F1 (keep) | Mean keep ratio | Invariant-loss rate |",
        "|---|---:|---:|---:|",
    ]
    for name, m in results.items():
        lines.append(f"| {name} | {m['f1']:.3f} | {m['keep']:.3f} | {m['loss']:.1%} ({m['lossy']}/{n}) |")
    return "\n".join(lines)


def verdict(results: dict[str, dict]) -> str:
    model, base = results.get("model"), results["rules baseline"]
    if model is None:
        return "Go/no-go: no model scored."
    more_compression = model["keep"] < base["keep"]
    # Extra = an item the model drops that the rules baseline kept, in any record.
    extra = sum(1 for m, b in zip(model["missing"], base["missing"]) if Counter(m) - Counter(b))
    go = more_compression and extra == 0
    return (
        f"Go/no-go: {'GO' if go else 'NO-GO'} "
        f"(compresses more than rules: {'yes' if more_compression else 'no'}; "
        f"records with extra invariant losses vs rules: {extra})"
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=os.path.join(HERE, "data"), help="folder with test.jsonl")
    ap.add_argument("--split", default="test")
    ap.add_argument("--model", default=os.path.join(HERE, "out"))
    ap.add_argument("--rate", type=float, default=0.6, help="share of words the model keeps")
    ap.add_argument("--baselines-only", action="store_true", help="skip the model (no ML libraries needed)")
    ap.add_argument("--write", action="store_true", help="also write training/results.md")
    args = ap.parse_args(argv)

    path = os.path.join(args.data, f"{args.split}.jsonl")
    if not os.path.exists(path):
        print(f"no split at {path}; run scripts/build_dataset.py first", file=sys.stderr)
        return 1
    records = load_split(path)
    if not records:
        print(f"{path} is empty", file=sys.stderr)
        return 1

    results: dict[str, dict] = {}
    gold_by_words = {id(r["words"]): r["labels"] for r in records}
    results["gold labels"] = score(records, lambda w: gold_by_words[id(w)])
    results["keep everything"] = score(records, keep_all)
    results["rules baseline"] = score(records, rules)
    if not args.baselines_only:
        from compress_model import compress_words, load

        model = load(args.model)
        results["model"] = score(records, lambda w: compress_words(w, model, args.rate))

    report = table(results, len(records)) + "\n\n" + verdict(results)
    if not args.baselines_only:
        report += f"\n\nModel: {args.model} at rate {args.rate}."
    print(report)
    if args.write:
        out = os.path.join(HERE, "results.md")
        with open(out, "w", encoding="utf-8", newline="\n") as f:
            f.write("# Keep/drop model results\n\n" + report + "\n")
        print(f"\nwrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
