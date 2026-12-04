"""Tests for the pure parts of compressor.py. Needs no model, torch or transformers.

    python space/test_compressor.py
"""
from __future__ import annotations

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import compressor as c  # noqa: E402


def forced_words(text: str) -> list[str]:
    ws = text.split()
    return [ws[i] for i in sorted(c.forced_indices(text))]


def fake_score(batch: list[list[str]]) -> list[list[float]]:
    """Longer words are more likely to be kept."""
    return [[len(w) / 100 for w in ws] for ws in batch]


class ForcedKeepTest(unittest.TestCase):
    def test_kinds(self):
        cases = {
            "wait for 30 seconds please": ["30", "seconds"],
            "costs about $5 today": ["$5"],
            "please do not touch it": ["not"],
            "it really shouldn't matter": ["shouldn't"],
            "you must check it": ["must"],
            "run `npm test` first": ["`npm", "test`"],
            'print the text "hello there" now': ['"hello', 'there"'],
            "see https://example.com/docs for details": ["https://example.com/docs"],
            "open src/lib/x.ts here": ["src/lib/x.ts"],
            "mail dev@example.com today": ["dev@example.com"],
            "say {{name}} here": ["{{name}}"],
            "use ${HOME_DIR} here": ["${HOME_DIR}"],
            "this is IMPORTANT stuff": ["IMPORTANT"],
            "we like Python a lot": ["Python"],
            "the 'quoted' word": ["'quoted'"],
        }
        for text, expected in cases.items():
            with self.subTest(text=text):
                self.assertEqual(forced_words(text), expected)

    def test_sentence_initial_capital_not_forced(self):
        self.assertEqual(forced_words("Please read this. Then stop."), [])

    def test_line_markers_forced(self):
        text = "# Title here\n- first item\n1. second item\nnot a - marker"
        self.assertEqual(forced_words(text), ["#", "-", "1.", "not"])

    def test_invariants_reused(self):
        self.assertEqual(c.invariants("don't use 5 ms"), ["neg:not", "num:5ms"])


class SelectTest(unittest.TestCase):
    def test_top_k_in_order(self):
        probs = [0.1, 0.9, 0.5, 0.8, 0.2]
        self.assertEqual(c.select(probs, 0.6, set()), [0, 1, 1, 1, 0])

    def test_ceil(self):
        self.assertEqual(sum(c.select([0.5] * 10, 0.31, set())), 4)

    def test_forced_always_kept(self):
        probs = [0.9, 0.8, 0.1, 0.0]
        self.assertEqual(c.select(probs, 0.5, {3}), [1, 0, 0, 1])

    def test_forced_beyond_rate(self):
        self.assertEqual(c.select([0.0] * 4, 0.3, {0, 1, 2}), [1, 1, 1, 0])

    def test_ties_prefer_earlier(self):
        self.assertEqual(c.select([0.5, 0.5, 0.5], 0.4, set()), [1, 1, 0])

    def test_empty(self):
        self.assertEqual(c.select([], 0.6, set()), [])


class ReassembleTest(unittest.TestCase):
    def test_keep_all_is_identity(self):
        text = "  # Head\n\n- one  two\n    indented line\t end\n"
        self.assertEqual(c.reassemble(text, [1] * len(text.split())), text)

    def test_drop_mid_line(self):
        self.assertEqual(c.reassemble("a b c", [1, 0, 1]), "a c")

    def test_drop_line_end_keeps_newline(self):
        self.assertEqual(c.reassemble("a b\nc d", [1, 0, 1, 1]), "a\nc d")

    def test_indentation_kept(self):
        text = "- item one\n    - nested two\n"
        self.assertEqual(c.reassemble(text, [1, 0, 1, 1, 0, 1]), "- one\n    - two\n")

    def test_drop_first_word_of_indented_line(self):
        self.assertEqual(c.reassemble("x\n  a b", [1, 0, 1]), "x\n  b")

    def test_drop_last_word_keeps_trailing_newline(self):
        self.assertEqual(c.reassemble("a b\n", [1, 0]), "a\n")

    def test_drop_whole_line_keeps_line_break(self):
        self.assertEqual(c.reassemble("x\n  a b\ny", [1, 0, 0, 1]), "x\n\ny")

    def test_whitespace_only(self):
        self.assertEqual(c.reassemble("  \n ", []), "  \n ")

    def test_label_count_checked(self):
        with self.assertRaises(ValueError):
            c.reassemble("a b", [1])


class FenceTest(unittest.TestCase):
    TEXT = (
        "Please make sure that you run this:\n"
        "```bash\n"
        "  echo the a an   of\n"
        "```\n"
        "and then the end of it all here\n"
    )

    def test_split(self):
        parts = c.split_fences(self.TEXT)
        self.assertEqual([p[0] for p in parts], [False, True, False])
        self.assertEqual("".join(p[1] for p in parts), self.TEXT)

    def test_code_verbatim(self):
        [res] = c.compress_texts([self.TEXT], fake_score, rate=0.3)
        self.assertIn("```bash\n  echo the a an   of\n```", res.compressed)
        self.assertLess(len(res.compressed), len(self.TEXT))

    def test_unclosed_fence_runs_to_end(self):
        text = "intro words\n```\ncode the a\n"
        [res] = c.compress_texts([text], fake_score, rate=0.3)
        self.assertTrue(res.compressed.endswith("```\ncode the a\n"))


class CompressTextsTest(unittest.TestCase):
    def test_batch_and_counts(self):
        calls = []

        def score(batch):
            calls.append(batch)
            return fake_score(batch)

        texts = ["alpha be gamma de", "", "x\n```\nfoo bar\n```", "   "]
        results = c.compress_texts(texts, score, rate=0.5)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0], [["alpha", "be", "gamma", "de"], ["x"]])
        self.assertEqual(results[0], c.Result("alpha gamma", 2, 4))
        self.assertEqual(results[1], c.Result("", 0, 0))
        self.assertEqual(results[2], c.Result("x\n```\nfoo bar\n```", 5, 5))
        self.assertEqual(results[3], c.Result("   ", 0, 0))

    def test_no_words_skips_model(self):
        def score(_batch):
            raise AssertionError("score should not be called")

        self.assertEqual(c.compress_texts(["", "  "], score), [c.Result("", 0, 0), c.Result("  ", 0, 0)])

    def test_forced_words_survive(self):
        text = "Please do not ever delete the file src/app.ts unless asked"
        [res] = c.compress_texts([text], lambda b: [[0.0] * len(ws) for ws in b], rate=0.3)
        for w in ("not", "src/app.ts", "unless"):
            self.assertIn(w, res.compressed.split())

    def test_output_is_subsequence(self):
        text = "The quick brown fox\n  jumps over the lazy dog, 3 times.\n"
        [res] = c.compress_texts([text], fake_score, rate=0.4)
        it = iter(text.split())
        self.assertTrue(all(any(w == o for o in it) for w in res.compressed.split()))
        self.assertEqual(res.compressed.count("\n"), text.count("\n"))


class NoHeavyImportsTest(unittest.TestCase):
    def test_torch_not_imported(self):
        self.assertNotIn("torch", sys.modules)
        self.assertNotIn("transformers", sys.modules)


if __name__ == "__main__":
    unittest.main()
