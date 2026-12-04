"""Run: python -m unittest training/scripts/test_common.py  (or python training/scripts/test_common.py)"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import (  # noqa: E402
    apply_labels,
    check_invariants,
    invariants,
    is_subsequence,
    labels_for,
    repair_labels,
    words,
)


class LabelsFor(unittest.TestCase):
    def test_simple_deletion(self):
        o = words("Please make sure you always run the tests")
        c = words("always run tests")
        self.assertEqual(labels_for(o, c), [0, 0, 0, 0, 1, 1, 0, 1])

    def test_repeated_words_greedy(self):
        o = words("a b a c")
        c = words("a c")
        self.assertEqual(labels_for(o, c), [1, 0, 0, 1])

    def test_repeated_word_must_skip_first(self):
        # A set-membership labeller would keep both "x"s; the alignment keeps only the last.
        o = words("x y x")
        c = words("y x")
        self.assertEqual(labels_for(o, c), [0, 1, 1])

    def test_repeated_words_reproduce_compressed(self):
        o = words("the cat saw the dog and the dog saw the cat")
        c = words("cat saw dog the cat")
        labels = labels_for(o, c)
        self.assertEqual(apply_labels(o, labels), c)
        self.assertEqual(sum(labels), len(c))

    def test_not_subsequence_raises(self):
        with self.assertRaises(ValueError):
            labels_for(words("run the tests"), words("tests run"))
        self.assertFalse(is_subsequence(words("tests run"), words("run the tests")))

    def test_edited_word_is_not_a_match(self):
        self.assertFalse(is_subsequence(["test"], ["tests"]))

    def test_empty(self):
        self.assertEqual(labels_for(words("a b"), []), [0, 0])


class CheckInvariants(unittest.TestCase):
    def test_do_not_equals_dont(self):
        self.assertEqual(check_invariants("Do not delete files.", "Don't delete files."), [])
        self.assertEqual(check_invariants("Don't delete files.", "Do not delete files."), [])

    def test_dropped_negation(self):
        self.assertEqual(check_invariants("Do not delete files.", "Delete files."), ["neg:not"])
        self.assertEqual(check_invariants("Don't delete files.", "Delete files."), ["neg:not"])

    def test_negation_count_aware(self):
        o = "Do not push and do not merge."
        self.assertEqual(check_invariants(o, "not push, and merge."), ["neg:not"])
        self.assertEqual(check_invariants(o, "not push and not merge."), [])

    def test_dropped_number(self):
        o = "Retry the request 3 times with a 500 ms delay."
        self.assertEqual(check_invariants(o, "Retry request 3 times, 500 ms delay."), [])
        self.assertEqual(check_invariants(o, "Retry request times, 500 ms delay."), ["num:3"])
        self.assertEqual(check_invariants(o, "Retry request 3 times, 500 delay."), ["num:500ms"])

    def test_percent_and_currency(self):
        o = "Budget is $40 and coverage must stay above 80 %."
        self.assertIn("num:$40", invariants(o))
        self.assertIn("num:80%", invariants(o))
        self.assertEqual(check_invariants(o, "Budget $40, coverage must stay above 80 %."), ["modal:and"])

    def test_modals_and_phrases(self):
        o = "You must keep at least two reviewers."
        self.assertEqual(check_invariants(o, "must keep at least two reviewers."), [])
        self.assertEqual(check_invariants(o, "must keep two reviewers."), ["modal:at least"])

    def test_code_quotes_urls_paths(self):
        o = 'Run `npm test` in src/lib and see https://example.com/docs or say "ship it".'
        self.assertEqual(check_invariants(o, o), [])
        missing = check_invariants(o, 'Run `npm in src/lib, see https://example.com/docs or say "ship it".')
        self.assertIn("code:`npm test`", missing)
        self.assertIn("modal:and", missing)

    def test_placeholders_and_vars(self):
        o = "Greet {{user_name}} and log ${count} items."
        self.assertEqual(check_invariants(o, "Greet {{user_name}} and log ${count} items."), [])
        self.assertEqual(check_invariants(o, "Greet and log ${count} items."), ["placeholder:{{user_name}}"])

    def test_caps_and_names(self):
        o = "Store the key in ANTHROPIC_API_KEY and deploy with Vercel."
        self.assertEqual(check_invariants(o, "Store key in ANTHROPIC_API_KEY and deploy with Vercel."), [])
        self.assertEqual(
            check_invariants(o, "Store key and deploy."),
            ["caps:ANTHROPIC_API_KEY", "name:Vercel"],
        )

    def test_sentence_initial_word_is_not_a_name(self):
        self.assertNotIn("name:Store", invariants("Store the key. Then stop."))
        self.assertNotIn("name:Then", invariants("Store the key. Then stop."))

    def test_name_becoming_sentence_initial_still_counts(self):
        o = "Always use Python for scripts."
        self.assertEqual(check_invariants(o, "Always Python for scripts."), [])

    def test_lost_line_break_makes_a_false_name(self):
        # Why evaluate.py still discounts items the gold labels also drop: the splits keep
        # words but not line breaks, so a line-initial word turns into a "name".
        o = "## Rules\nKeep replies short."
        self.assertNotIn("name:Keep", invariants(o))
        self.assertIn("name:Keep", invariants(" ".join(words(o))))


class RepairLabels(unittest.TestCase):
    def repair(self, original, compressed):
        return repair_labels(original, labels_for(words(original), words(compressed)))

    def test_restores_dropped_rule_words(self):
        o = "Run all tests and do not skip any of them."
        labels, flipped = self.repair(o, "Run tests do not skip them.")
        self.assertEqual(apply_labels(words(o), labels), words("Run all tests and do not skip any them."))
        self.assertEqual(flipped, 3)  # all, and, any; "of" stays dropped

    def test_restores_number_unit_and_both_words_of_phrase(self):
        o = "Wait at least 500 ms between the retries."
        labels, flipped = self.repair(o, "Wait between retries.")
        self.assertEqual(" ".join(apply_labels(words(o), labels)), "Wait at least 500 ms between retries.")
        self.assertEqual(flipped, 4)

    def test_restores_whole_code_span_quote_and_name(self):
        o = 'Use the `npm run lint` script, say "looks good" and ping Priya.'
        labels, _ = self.repair(o, "Use script, say and ping")
        kept = " ".join(apply_labels(words(o), labels))
        self.assertEqual(kept, 'Use `npm run lint` script, say "looks good" and ping Priya.')
        self.assertEqual(check_invariants(o, kept), [])

    def test_dont_word_is_kept(self):
        o = "Please don't commit secrets."
        labels, flipped = self.repair(o, "commit secrets.")
        self.assertEqual(apply_labels(words(o), labels), ["don't", "commit", "secrets."])
        self.assertEqual(flipped, 1)

    def test_no_flips_when_nothing_dropped(self):
        o = "You must always reply in English."
        labels, flipped = self.repair(o, "must always reply in English.")
        self.assertEqual(flipped, 0)
        self.assertEqual(labels, [0, 1, 1, 1, 1, 1])

    def test_only_dropped_copy_of_repeated_word_flips(self):
        o = "Check the file and the folder and stop."
        labels, flipped = self.repair(o, "Check file and folder stop.")
        self.assertEqual(flipped, 1)
        self.assertEqual(apply_labels(words(o), labels), words("Check file and folder and stop."))

    def test_label_count_mismatch_raises(self):
        with self.assertRaises(ValueError):
            repair_labels("one two", [1])

    def test_fenced_code_block_is_kept_whole(self):
        o = 'Reply like this:\n\n```json\n{"answer": "text", "ok": true}\n```\n\nThen stop `now`.'
        labels, _ = self.repair(o, "Reply this:\n```json\n{\"answer\":\n```\nstop `now`.")
        kept = apply_labels(words(o), labels)
        self.assertEqual(kept[kept.index("```json"):kept.index("```") + 1],
                         ["```json", '{"answer":', '"text",', '"ok":', "true}", "```"])

    def test_example_file_repairs_to_zero_loss(self):
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "raw", "example.jsonl")
        with open(path, encoding="utf-8") as f:
            for line in f:
                r = json.loads(line)
                o = words(r["original"])
                labels, _ = repair_labels(r["original"], labels_for(o, words(r["compressed"])))
                self.assertEqual(check_invariants(r["original"], " ".join(apply_labels(o, labels))), [])


class BuildRepair(unittest.TestCase):
    """build_dataset.label_records keeps lossy records, repairs them and counts flips."""

    def test_label_records(self):
        from build_dataset import label_records

        filler = " ".join(["word"] * 20)
        rows = [
            {"id": "t-1", "domain": "d", "original": f"Do not skip any {filler} step please.",
             "compressed": f"Do skip {filler}"},  # drops not, any: repaired to 24/26 kept
            {"id": "t-2", "domain": "d", "original": f"Keep it short {filler} please.",
             "compressed": f"Keep short {filler}"},  # clean
            {"id": "t-3", "domain": "d", "original": f"Run the tests {filler}",
             "compressed": f"tests Run {filler}"},  # not a subsequence: rejected
        ]
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "batch-99.jsonl")
            with open(path, "w", encoding="utf-8") as f:
                f.write("\n".join(json.dumps(r) for r in rows) + "\n{broken\n")
            records, skipped, stats = label_records([path])
        self.assertEqual([r["id"] for r in records], ["t-1", "t-2"])
        self.assertEqual(skipped, {"not-subsequence": 1, "json-parse": 1})
        self.assertEqual(stats["d"]["flipped"], 2)
        self.assertEqual(stats["d"]["repaired"], 1)
        t1 = records[0]
        self.assertEqual(apply_labels(t1["words"], t1["labels"])[:4], ["Do", "not", "skip", "any"])

    def test_ratio_bound_checked_after_repair(self):
        from validate import Seen, check_record

        # 21 words, compressed keeps 5 (0.24 raw), repair restores and/or/not etc. to pass.
        o = "You must not and should never or always only every all any each exactly a b c d e f g"
        c = "You must not and should"
        chk = check_record({"id": "r", "domain": "d", "original": o, "compressed": c}, Seen())
        self.assertLess(chk.raw_ratio, 0.25)
        self.assertGreaterEqual(chk.ratio, 0.25)
        self.assertEqual(chk.reasons, [])
        self.assertTrue(chk.lost)
        strict = check_record({"id": "r", "domain": "d", "original": o, "compressed": c}, Seen(), True)
        self.assertEqual(strict.reasons, ["lost-invariant"])


if __name__ == "__main__":
    unittest.main()
