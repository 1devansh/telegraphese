# %% [markdown]
# # Telegraphese keep/drop compressor: training
#
# Word-level token classification (0 = drop, 1 = keep), in the style of LLMLingua-2.
# Runs as a script (`python training/train.py --data training/data --out training/out`)
# or as cells in a Kaggle notebook with a GPU. Kaggle ships transformers, datasets,
# torch and scikit-learn, so nothing needs installing.
#
# To push to the Hugging Face Hub, log in first with your own token (for example from
# Kaggle Secrets: `from huggingface_hub import login; login(token=...)`) and pass
# `--push-to <user>/<repo>`. No token is stored in this file.

# %%
from __future__ import annotations

import argparse
import json
import os
import sys

DEFAULT_BASE = "microsoft/llmlingua-2-bert-base-multilingual-cased-meetingbank"
SMALL_BASE = "distilbert-base-cased"


def parse_args(argv=None):
    ap = argparse.ArgumentParser(description="Train the keep/drop compressor")
    ap.add_argument("--data", default="/kaggle/input/telegraphese-keepdrop/",
                    help="folder with train.jsonl, val.jsonl (and test.jsonl)")
    ap.add_argument("--base", default=DEFAULT_BASE,
                    help=f"base checkpoint; smaller alternative: {SMALL_BASE}")
    ap.add_argument("--out", default="out", help="where the trained model is saved")
    ap.add_argument("--epochs", type=float, default=3)
    ap.add_argument("--lr", type=float, default=2e-5)
    ap.add_argument("--batch-size", type=int, default=16)
    ap.add_argument("--max-length", type=int, default=512)
    ap.add_argument("--stride", type=int, default=128,
                    help="token overlap between windows for texts longer than --max-length")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--push-to", default=None, metavar="REPO",
                    help="optional Hugging Face Hub repo id; requires a prior login")
    # parse_known_args so the notebook kernel's own arguments are ignored.
    args, _unknown = ap.parse_known_args(argv)
    return args


args = parse_args()
print(vars(args))

# %%
import numpy as np  # noqa: E402
import torch  # noqa: E402
from datasets import Dataset  # noqa: E402
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score  # noqa: E402
from transformers import (  # noqa: E402
    AutoModelForTokenClassification,
    AutoTokenizer,
    DataCollatorForTokenClassification,
    Trainer,
    TrainingArguments,
    set_seed,
)

set_seed(args.seed)
print("CUDA available:", torch.cuda.is_available())


def load_split(name: str) -> list[dict]:
    path = os.path.join(args.data, f"{name}.jsonl")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        rows = [json.loads(line) for line in f if line.strip()]
    for r in rows:
        if len(r["words"]) != len(r["labels"]):
            raise ValueError(f"{name}: {r['id']} has {len(r['words'])} words but {len(r['labels'])} labels")
    return rows


train_rows, val_rows = load_split("train"), load_split("val")
if not train_rows:
    sys.exit(f"no training data in {args.data}")
print(f"train {len(train_rows)}  val {len(val_rows)}")

# %%
tokenizer = AutoTokenizer.from_pretrained(args.base)
if not tokenizer.is_fast:
    sys.exit("a fast tokenizer is required (word_ids and offsets)")


def encode(batch):
    """Tokenise pre-split words into windows of max_length tokens.

    Each word's label goes on its first sub-token (word id changes). When a window
    starts in the middle of a word, that leftover piece is skipped: offsets are
    relative to each word with is_split_into_words=True, so a non-zero start there
    means it is not the word's first sub-token. Everything else is -100.
    """
    enc = tokenizer(
        batch["words"],
        is_split_into_words=True,
        truncation=True,
        max_length=args.max_length,
        stride=args.stride,
        return_overflowing_tokens=True,
        return_offsets_mapping=True,
    )
    labels = []
    for i in range(len(enc["input_ids"])):
        source = enc["overflow_to_sample_mapping"][i]
        word_labels = batch["labels"][source]
        offsets = enc["offset_mapping"][i]
        row, prev = [], None
        for word_id, (start, _end) in zip(enc.word_ids(i), offsets):
            first = word_id is not None and word_id != prev and not (prev is None and start != 0)
            row.append(int(word_labels[word_id]) if first else -100)
            prev = word_id
        labels.append(row)
    enc["labels"] = labels
    enc.pop("offset_mapping")
    enc.pop("overflow_to_sample_mapping")
    return enc


def to_dataset(rows):
    ds = Dataset.from_list([{"words": r["words"], "labels": r["labels"]} for r in rows])
    return ds.map(encode, batched=True, remove_columns=ds.column_names)


train_ds = to_dataset(train_rows)
val_ds = to_dataset(val_rows) if val_rows else None
print(f"train windows {len(train_ds)}  val windows {len(val_ds) if val_ds is not None else 0}")

# %%
model = AutoModelForTokenClassification.from_pretrained(
    args.base,
    num_labels=2,
    id2label={0: "drop", 1: "keep"},
    label2id={"drop": 0, "keep": 1},
    ignore_mismatched_sizes=True,
)


def compute_metrics(eval_pred):
    logits, labels = eval_pred
    preds = np.argmax(logits, axis=-1)
    mask = labels != -100
    y_true, y_pred = labels[mask], preds[mask]
    return {
        "keep_f1": f1_score(y_true, y_pred, pos_label=1, zero_division=0),
        "keep_precision": precision_score(y_true, y_pred, pos_label=1, zero_division=0),
        "keep_recall": recall_score(y_true, y_pred, pos_label=1, zero_division=0),
        "accuracy": accuracy_score(y_true, y_pred),
        "gold_keep_ratio": float(y_true.mean()) if y_true.size else 0.0,
        "pred_keep_ratio": float(y_pred.mean()) if y_pred.size else 0.0,
    }


common_kwargs = dict(
    output_dir=os.path.join(args.out, "checkpoints"),
    learning_rate=args.lr,
    num_train_epochs=args.epochs,
    per_device_train_batch_size=args.batch_size,
    per_device_eval_batch_size=args.batch_size * 2,
    weight_decay=0.01,
    warmup_steps=max(1, int(0.1 * args.epochs * len(train_ds) // args.batch_size)),
    logging_steps=25,
    save_strategy="epoch" if val_ds is not None else "no",
    save_total_limit=1,
    load_best_model_at_end=val_ds is not None,
    metric_for_best_model="keep_f1" if val_ds is not None else None,
    fp16=torch.cuda.is_available(),
    report_to="none",
    seed=args.seed,
)
strategy = "epoch" if val_ds is not None else "no"
try:
    training_args = TrainingArguments(eval_strategy=strategy, **common_kwargs)
except TypeError:  # older transformers
    training_args = TrainingArguments(evaluation_strategy=strategy, **common_kwargs)

trainer = Trainer(
    model=model,
    args=training_args,
    train_dataset=train_ds,
    eval_dataset=val_ds,
    data_collator=DataCollatorForTokenClassification(tokenizer),
    compute_metrics=compute_metrics,
)

# %%
trainer.train()
if val_ds is not None:
    metrics = trainer.evaluate()
    print({k: round(v, 4) if isinstance(v, float) else v for k, v in metrics.items()})
else:
    metrics = {}

# %%
os.makedirs(args.out, exist_ok=True)
trainer.save_model(args.out)
tokenizer.save_pretrained(args.out)
with open(os.path.join(args.out, "telegraphese.json"), "w", encoding="utf-8") as f:
    json.dump(
        {
            "base": args.base,
            "max_length": args.max_length,
            "stride": args.stride,
            "labels": {"0": "drop", "1": "keep"},
            "val_metrics": metrics,
        },
        f,
        indent=2,
    )
print("saved to", os.path.abspath(args.out))

# %%
if args.push_to:
    model.push_to_hub(args.push_to)
    tokenizer.push_to_hub(args.push_to)
    print("pushed to https://huggingface.co/" + args.push_to)
