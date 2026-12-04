# Training a local keep/drop compressor

A small token-classification model that compresses prompts by **deleting words**, in the
style of LLMLingua-2. Each word gets a label: keep (1) or drop (0).

## Where it fits

The site has three modes:

- `claude`: Claude rewrites the prompt in telegraph style, then reads it back and audits it.
- `free`: no API key, runs locally. Today this uses a hand-written rules compressor.
- `verified`: local compression, then Claude's read-back and audit check what survived.

This model is meant to replace the rules compressor in `free` (and so in `verified`). It only
ships if it passes the go/no-go rule below.

## Data

Raw batches live in `data/raw/batch-NN.jsonl`, one JSON record per line:

```json
{"id":"b03-017","domain":"coding-agent-rules","original":"<verbose prompt>","compressed":"<same prompt with words deleted>"}
```

**Subsequence rule:** `compressed.split()` must be an order-preserving subsequence of
`original.split()`. Words are split on whitespace and compared exactly. Words are only
deleted, never edited or added. That makes the labels exact: `scripts/common.py`
`labels_for()` aligns the two word lists greedily from left to right.

A record must also keep every must-never-change item (`scripts/common.py` `invariants()`):
numbers with units, % and currency; negations (not, n't, no, never, without, none, nor,
cannot, neither); modals and quantifiers (must, shall, should, may, might, can, always,
only, every, all, any, each, exactly, unless, except, until, before, after, if, or, and,
at least, at most); backtick code, quoted strings, URLs, paths, emails, `{{placeholders}}`,
`${vars}`; ALL-CAPS tokens; and capitalised words that are not sentence-initial. The check
is count-aware, and "n't" counts as "not".

Other limits: original 20 to 600 words, unique ids, no duplicate originals, and a keep
ratio of 0.25 to 0.97 after repair.

**Repair, not rejection:** a labelled record that drops a must-never-change item is kept,
not thrown away. `build_dataset.py` sets keep=1 on every word that carries an invariant
item, and on every word inside a fenced code block, then prints how many labels it
flipped per domain. This matches inference, where `compress_model.py` force-keeps the
same words. `validate.py` reports these drops as warnings. `--strict` fails only on hard
errors (parse, fields, duplicate ids or originals, not a subsequence, length, ratio), and
`--strict-invariants` also fails on drops.

`data/raw/example.jsonl` holds 5 hand-written records for trying the scripts. The build
skips it unless you pass `--include-example`.

**Provenance:** the prompts are synthetic. Kiro agents wrote and labelled them for this
project. No user data is included. The dataset is MIT licensed, like the repo.

## Steps

Run from the repo root. Steps 1, 2 and the baseline part of step 4 use only the standard
library.

1. **Validate** the raw batches:

   ```sh
   python training/scripts/validate.py training/data/raw/batch-*.jsonl --strict
   ```

   It prints counts per domain, a keep-ratio histogram, failures by reason, up to 5
   examples, and the invariant-drop warnings. `--write-clean clean.jsonl` saves only the
   passing records.

2. **Build** the labelled splits (90/5/5 by a stable hash of `id`, per domain). Records
   with hard errors are skipped and counted; invariant drops are repaired:

   ```sh
   python training/scripts/build_dataset.py
   ```

   This writes `training/data/{train,val,test}.jsonl` as `{id, domain, words, labels}`.
   The splits are committed with the repo.

3. **Train on Kaggle** (free GPU):
   - Upload `train.jsonl`, `val.jsonl` and `test.jsonl` as a Kaggle dataset named
     `telegraphese-keepdrop`.
   - Create a notebook with a GPU, add the dataset, and paste `training/train.py` (its
     `# %%` markers split it into cells), or upload it and run
     `!python train.py --out /kaggle/working/out`.
   - Defaults: base `microsoft/llmlingua-2-bert-base-multilingual-cased-meetingbank`,
     3 epochs, lr 2e-5, fp16, max 512 tokens with a sliding window. For a smaller model,
     use `--base distilbert-base-cased`.
   - Optional: `--push-to <user>/<repo>` uploads to the Hugging Face Hub. Log in first with
     your own token (Kaggle Secrets plus `huggingface_hub.login()`). Never paste a token
     into the code.
   - Download `out/` into `training/out/`. That folder is gitignored.

4. **Evaluate** on the test split:

   ```sh
   pip install -r training/requirements.txt     # local runs only
   python training/evaluate.py --model training/out --rate 0.6 --write
   python training/evaluate.py --baselines-only  # no ML libraries needed
   ```

   It prints a markdown table (token F1, mean keep ratio, invariant-loss rate) for the
   model, the gold labels, "keep everything" and a rules baseline. With `--write` it also
   saves `training/results.md`. Try a quick compression with
   `python training/compress_model.py --model training/out prompt.md`.

5. **Export** to ONNX with int8 quantisation:

   ```sh
   python training/export_onnx.py --model training/out
   ```

   Under about 60 MB is comfortable for `transformers.js` in the browser. Anything larger
   should be served from a Hugging Face Space.

At inference, `compress_model.py` always keeps words that carry an invariant item, words
inside backticks or quotes, and list or heading markers. It copies fenced code blocks
verbatim.

## Go/no-go

On the held-out test split, the model ships only if both are true:

- **More compression:** its mean keep ratio is lower than the rules baseline's.
- **Zero extra must-never-change losses:** no test record where the model drops an item
  (number, negation, modal, code, name and so on) that the rules baseline kept.

`evaluate.py` prints the verdict under the table. If it says NO-GO, `free` mode keeps the
rules compressor.
