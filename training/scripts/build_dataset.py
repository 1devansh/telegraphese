"""Merge validated raw batches into labelled train/val/test splits (standard library only).

    python training/scripts/build_dataset.py [--raw-dir training/data/raw] [--out-dir training/data] [--include-example]

Records with hard errors (see validate.py) are skipped and counted. Dropped
must-never-change items are repaired: every word carrying one is relabelled keep
(1), and the flips are counted per domain. The keep-ratio bound 0.25-0.97 is
checked after repair. Each split line is
{"id", "domain", "words": [...], "labels": [0|1, ...]}.

Split: 90/5/5, stratified by domain. Inside each domain, records are ordered by
sha256(id) and the first ~5% go to test, the next ~5% to val, the rest to train,
so the same records always land in the same split.
"""
from __future__ import annotations

import argparse
import glob
import hashlib
import json
import os
import sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import words  # noqa: E402
from validate import Seen, validate  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
TRAINING = os.path.dirname(HERE)
EXAMPLE = "example.jsonl"
VAL_SHARE = TEST_SHARE = 0.05


def stable_hash(rid: str) -> str:
    return hashlib.sha256(rid.encode("utf-8")).hexdigest()


def held_out_count(n: int, share: float) -> int:
    """At least one held-out record per domain once a domain has 3+ records."""
    if n < 3:
        return 0
    return max(1, round(n * share))


def split(records: list[dict]) -> dict[str, list[dict]]:
    by_domain: dict[str, list[dict]] = defaultdict(list)
    for r in records:
        by_domain[r["domain"]].append(r)
    out: dict[str, list[dict]] = {"train": [], "val": [], "test": []}
    for domain in sorted(by_domain):
        group = sorted(by_domain[domain], key=lambda r: stable_hash(r["id"]))
        n_test = held_out_count(len(group), TEST_SHARE)
        n_val = held_out_count(len(group), VAL_SHARE)
        out["test"].extend(group[:n_test])
        out["val"].extend(group[n_test : n_test + n_val])
        out["train"].extend(group[n_test + n_val :])
    for name in out:
        out[name].sort(key=lambda r: r["id"])
    return out


def label_records(files: list[str]) -> tuple[list[dict], Counter, dict[str, Counter]]:
    """Validate, label and repair. Returns (records, skipped by reason, per-domain stats)."""
    labelled: list[dict] = []
    skipped: Counter[str] = Counter()
    stats: dict[str, Counter] = defaultdict(Counter)
    for _path, _n, rec, chk in validate(files, Seen()):
        if chk.reasons:
            skipped[chk.reasons[0].split(" ")[0]] += 1
            continue
        domain = rec["domain"]
        stats[domain]["records"] += 1
        stats[domain]["flipped"] += chk.flipped
        stats[domain]["repaired"] += 1 if chk.flipped else 0
        labelled.append({"id": rec["id"], "domain": domain, "words": words(rec["original"]), "labels": chk.labels})
    return labelled, skipped, stats


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw-dir", default=os.path.join(TRAINING, "data", "raw"))
    ap.add_argument("--out-dir", default=os.path.join(TRAINING, "data"))
    ap.add_argument("--include-example", action="store_true", help=f"also use {EXAMPLE} (off by default)")
    args = ap.parse_args(argv)

    files = sorted(glob.glob(os.path.join(args.raw_dir, "*.jsonl")))
    if not args.include_example:
        files = [f for f in files if os.path.basename(f) != EXAMPLE]
    if not files:
        print(f"no raw files found in {args.raw_dir}", file=sys.stderr)
        return 1

    labelled, skipped, stats = label_records(files)
    splits = split(labelled)
    os.makedirs(args.out_dir, exist_ok=True)
    print(f"raw files: {len(files)}  usable records: {len(labelled)}  skipped: {sum(skipped.values())}")
    for reason, n in skipped.most_common():
        print(f"  skipped {reason}: {n}")
    print("labels flipped to keep by invariant repair, per domain:")
    for domain in sorted(stats):
        s = stats[domain]
        print(f"  {domain:32s} {s['flipped']:5d} labels in {s['repaired']}/{s['records']} records")
    print(f"  {'total':32s} {sum(s['flipped'] for s in stats.values()):5d} labels")
    for name, recs in splits.items():
        path = os.path.join(args.out_dir, f"{name}.jsonl")
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            for r in recs:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        n_words = sum(len(r["words"]) for r in recs)
        keep = sum(sum(r["labels"]) for r in recs) / max(1, n_words)
        print(f"  {name:5s} {len(recs):6d} records  {n_words:8d} words  keep {keep:.3f}  -> {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
