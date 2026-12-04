"""Full validator for raw keep/drop batches (standard library only).

    python training/scripts/validate.py training/data/raw/batch-*.jsonl [--strict] [--strict-invariants] [--write-clean clean.jsonl]

Hard errors (a record fails): JSON parse, required fields, ids unique across all
files, compressed is a word subsequence of original, original 20-600 words, keep
ratio 0.25-0.97 after repair, no exact duplicate originals.

Warnings: must-never-change items the compressed text dropped. These are repaired
(the words are relabelled keep) when the dataset is built, so they do not fail a
record unless --strict-invariants is given.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys
from collections import Counter
from dataclasses import dataclass, field

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import check_invariants, is_subsequence, labels_for, repair_labels, words  # noqa: E402

REQUIRED = ("id", "domain", "original", "compressed")
MIN_KEEP, MAX_KEEP = 0.25, 0.97
MIN_WORDS, MAX_WORDS = 20, 600


class Seen:
    """Cross-file state for uniqueness checks."""

    def __init__(self) -> None:
        self.ids: set[str] = set()
        self.originals: set[str] = set()


@dataclass
class Checked:
    reasons: list[str] = field(default_factory=list)  # hard errors
    lost: list[str] = field(default_factory=list)  # invariant items dropped (warnings)
    ratio: float | None = None  # keep ratio after repair
    raw_ratio: float | None = None  # keep ratio as labelled
    labels: list[int] | None = None  # repaired keep/drop labels
    flipped: int = 0  # labels repaired from 0 to 1


def check_record(rec: object, seen: Seen, strict_invariants: bool = False) -> Checked:
    """Check one record and compute its repaired labels. Updates seen."""
    if not isinstance(rec, dict):
        return Checked(reasons=["not-an-object"])
    missing = [f for f in REQUIRED if not isinstance(rec.get(f), str) or not rec.get(f).strip()]
    if missing:
        return Checked(reasons=[f"missing-field:{f}" for f in missing])

    out = Checked()
    rid, original, compressed = rec["id"], rec["original"], rec["compressed"]
    if rid in seen.ids:
        out.reasons.append("duplicate-id")
    seen.ids.add(rid)
    if original in seen.originals:
        out.reasons.append("duplicate-original")
    seen.originals.add(original)

    o, c = words(original), words(compressed)
    out.raw_ratio = len(c) / max(1, len(o))
    if not MIN_WORDS <= len(o) <= MAX_WORDS:
        out.reasons.append("original-length-out-of-range")
    if not is_subsequence(c, o):
        out.reasons.append("not-subsequence")
        return out

    out.lost = check_invariants(original, compressed)
    out.labels, out.flipped = repair_labels(original, labels_for(o, c))
    out.ratio = sum(out.labels) / max(1, len(o))
    if strict_invariants and out.lost:
        out.reasons.append("lost-invariant")
    if not MIN_KEEP <= out.ratio <= MAX_KEEP:
        out.reasons.append("keep-ratio-out-of-range")
    return out


def iter_lines(path: str):
    with open(path, encoding="utf-8-sig") as f:
        for n, line in enumerate(f, 1):
            if line.strip():
                yield n, line


def validate(paths: list[str], seen: Seen | None = None, strict_invariants: bool = False):
    """Yield (path, line_no, record_or_None, Checked) for every non-blank line."""
    seen = seen or Seen()
    for path in paths:
        for n, line in iter_lines(path):
            try:
                rec = json.loads(line)
            except json.JSONDecodeError as e:
                yield path, n, None, Checked(reasons=[f"json-parse ({e.msg})"])
                continue
            yield path, n, rec, check_record(rec, seen, strict_invariants)


def histogram(ratios: list[float]) -> list[str]:
    buckets = Counter(min(9, int(r * 10)) for r in ratios)
    peak = max(buckets.values(), default=1)
    rows = []
    for b in range(10):
        n = buckets.get(b, 0)
        bar = "#" * round(30 * n / peak) if n else ""
        rows.append(f"  {b / 10:.1f}-{(b + 1) / 10:.1f}  {n:5d}  {bar}")
    return rows


def expand(patterns: list[str]) -> list[str]:
    out: list[str] = []
    for p in patterns:
        hits = sorted(glob.glob(p))
        out.extend(hits if hits else [p])
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", help="JSONL files (globs allowed)")
    ap.add_argument("--strict", action="store_true", help="exit 1 if any record has a hard error")
    ap.add_argument("--strict-invariants", action="store_true",
                    help="also treat dropped invariant items as failures (implies --strict)")
    ap.add_argument("--write-clean", metavar="OUT", help="write passing records to OUT (JSONL)")
    args = ap.parse_args(argv)

    files = expand(args.files)
    for f in files:
        if not os.path.isfile(f):
            print(f"error: no such file: {f}", file=sys.stderr)
            return 2

    total = passed = 0
    domains: Counter[str] = Counter()
    domains_ok: Counter[str] = Counter()
    reasons_count: Counter[str] = Counter()
    ratios: list[float] = []
    raw_ratios: list[float] = []
    examples: list[str] = []
    warned = flipped = 0
    lost_items: Counter[str] = Counter()
    warn_examples: list[str] = []
    clean: list[dict] = []

    for path, n, rec, chk in validate(files, strict_invariants=args.strict_invariants):
        total += 1
        is_obj = isinstance(rec, dict)
        domain = rec.get("domain", "?") if is_obj else "?"
        rid = rec.get("id", "?") if is_obj else "?"
        where = f"  {os.path.basename(path)}:{n} id={rid}"
        domains[domain] += 1
        if chk.ratio is not None:
            ratios.append(chk.ratio)
        if chk.raw_ratio is not None:
            raw_ratios.append(chk.raw_ratio)
        if chk.lost:
            warned += 1
            flipped += chk.flipped
            lost_items.update(chk.lost)
            if len(warn_examples) < 5:
                warn_examples.append(f"{where}: {', '.join(chk.lost[:6])}")
        if chk.reasons:
            reasons_count.update(r.split(" ")[0] for r in chk.reasons)
            if len(examples) < 5:
                examples.append(f"{where}: {', '.join(chk.reasons)}")
        else:
            passed += 1
            domains_ok[domain] += 1
            clean.append(rec)

    print(f"files: {len(files)}  records: {total}  passed: {passed}  failed: {total - passed}")
    if raw_ratios:
        print(f"mean keep ratio: {sum(raw_ratios) / len(raw_ratios):.3f} as labelled", end="")
        print(f", {sum(ratios) / len(ratios):.3f} after repair" if ratios else "")
    print("\nper domain (passed/total):")
    for d, n in sorted(domains.items()):
        print(f"  {d:32s} {domains_ok[d]:5d}/{n}")
    print("\nkeep-ratio histogram (after repair):")
    print("\n".join(histogram(ratios)))
    print("\nfailures by reason:")
    if reasons_count:
        for r, n in reasons_count.most_common():
            print(f"  {r:32s} {n}")
    else:
        print("  none")
    if examples:
        print("\nexample failures:")
        print("\n".join(examples))
    mode = "failures" if args.strict_invariants else "repaired at build"
    print(f"\nwarnings: dropped invariant items ({mode}): {warned} records, "
          f"{sum(lost_items.values())} items, {flipped} labels to flip")
    for item, n in lost_items.most_common(10):
        print(f"  {item:32s} {n}")
    if warn_examples:
        print("example warnings:")
        print("\n".join(warn_examples))

    if args.write_clean:
        os.makedirs(os.path.dirname(os.path.abspath(args.write_clean)), exist_ok=True)
        with open(args.write_clean, "w", encoding="utf-8", newline="\n") as f:
            for rec in clean:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        print(f"\nwrote {len(clean)} clean records to {args.write_clean}")

    strict = args.strict or args.strict_invariants
    return 1 if strict and passed != total else 0


if __name__ == "__main__":
    sys.exit(main())
