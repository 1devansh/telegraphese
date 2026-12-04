"""Quick self-check for one raw batch file: python training/scripts/check_batch.py training/data/raw/batch-01.jsonl"""
import json
import re
import sys

RULE = re.compile(r"\b(?:not|never|no|without|none|nor|cannot|must|only|always|unless|except)\b|n't", re.I)
NUM = re.compile(r"\d+(?:[.,]\d+)?")


def main(path: str) -> int:
    bad, ids, keeps = 0, set(), []
    with open(path, encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            if not line.strip():
                continue
            try:
                r = json.loads(line)
                o, c = r["original"].split(), r["compressed"].split()
            except Exception as e:  # noqa: BLE001
                bad += 1
                print(f"line {n}: unreadable ({e})")
                continue
            it = iter(o)
            probs = [] if all(w in it for w in c) else ["not-subsequence"]
            k = len(c) / max(1, len(o))
            keeps.append(k)
            if len(RULE.findall(r["compressed"])) < len(RULE.findall(r["original"])):
                probs.append("lost-rule-word")
            if sorted(NUM.findall(r["compressed"])) != sorted(NUM.findall(r["original"])):
                probs.append("lost-number")
            if not 0.25 <= k <= 0.95:
                probs.append(f"ratio {k:.2f}")
            if r.get("id") in ids:
                probs.append("dup-id")
            ids.add(r.get("id"))
            if probs:
                bad += 1
                print(r.get("id"), probs)
    mean = sum(keeps) / max(1, len(keeps))
    print(f"records {len(keeps)} mean keep {mean:.2f} bad {bad}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
