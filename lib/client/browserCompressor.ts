// The trained keep/drop compressor, run in the visitor's browser with transformers.js.
// Browser-only: transformers.js is imported lazily, the first time the model is needed.

import { compressSegmentsWith, DEFAULT_MAX_LENGTH, DEFAULT_STRIDE, type KeepDropModel } from "../local/keepDrop";
import type { Segment } from "../types";

export type LoadProgress = { loaded: number; total: number };

export type BrowserCompressor = {
  modelId: string;
  compress: (segments: Segment[], rate: number) => Promise<Map<number, string>>;
};

type Settings = { max_length?: unknown; stride?: unknown };

let cached: { modelId: string; promise: Promise<BrowserCompressor> } | null = null;

/** Bytes per file, so the progress line can sum over the tokenizer, config and weights. */
function progressTracker(onProgress?: (p: LoadProgress) => void) {
  const files = new Map<string, LoadProgress>();
  return (info: unknown) => {
    const i = info as { status?: string; file?: string; loaded?: number; total?: number };
    if (!onProgress || i.status !== "progress" || !i.file || typeof i.loaded !== "number" || typeof i.total !== "number") return;
    files.set(i.file, { loaded: i.loaded, total: i.total });
    let loaded = 0;
    let total = 0;
    for (const f of files.values()) {
      loaded += f.loaded;
      total += f.total;
    }
    onProgress({ loaded, total });
  };
}

async function readSettings(modelId: string): Promise<{ maxLength: number; stride: number }> {
  const fallback = { maxLength: DEFAULT_MAX_LENGTH, stride: DEFAULT_STRIDE };
  try {
    const res = await fetch(`https://huggingface.co/${modelId}/resolve/main/telegraphese.json`);
    if (!res.ok) return fallback;
    const s = (await res.json()) as Settings;
    const int = (v: unknown, d: number) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : d);
    return { maxLength: int(s.max_length, fallback.maxLength), stride: int(s.stride, fallback.stride) };
  } catch {
    return fallback;
  }
}

async function load(modelId: string, onProgress?: (p: LoadProgress) => void): Promise<BrowserCompressor> {
  if (typeof window === "undefined") throw new Error("The browser model only runs in a browser.");
  if (typeof WebAssembly === "undefined") throw new Error("This browser has no WebAssembly.");
  const { AutoModelForTokenClassification, AutoTokenizer, Tensor, env } = await import("@huggingface/transformers");
  // Only the Hub: never probe this site for local model files.
  env.allowLocalModels = false;
  const progress_callback = progressTracker(onProgress);
  const [tokenizer, model, settings] = await Promise.all([
    AutoTokenizer.from_pretrained(modelId, { progress_callback }),
    AutoModelForTokenClassification.from_pretrained(modelId, { dtype: "q8", progress_callback }),
    readSettings(modelId),
  ]);
  const specials = tokenizer.encode("", { add_special_tokens: true });
  const cls = specials[0];
  const sep = specials[specials.length - 1];
  if (typeof cls !== "number" || typeof sep !== "number") throw new Error("The tokenizer has no [CLS]/[SEP] tokens.");

  const keepDrop: KeepDropModel = {
    cls,
    sep,
    encodeWord: (word) => tokenizer.encode(word, { add_special_tokens: false }),
    logits: async (ids) => {
      const dims = [1, ids.length];
      const input_ids = new Tensor("int64", BigInt64Array.from(ids, (n) => BigInt(n)), dims);
      const attention_mask = new Tensor("int64", new BigInt64Array(ids.length).fill(BigInt(1)), dims);
      const out = (await model({ input_ids, attention_mask })) as { logits: { data: ArrayLike<number> } };
      return out.logits.data;
    },
  };

  return {
    modelId,
    compress: (segments, rate) => compressSegmentsWith(segments, keepDrop, { rate, maxLength: settings.maxLength, stride: settings.stride }),
  };
}

/** Loads the tokenizer and int8 model once per page; later calls reuse them. A failed load can be retried. */
export function loadBrowserCompressor(modelId: string, onProgress?: (p: LoadProgress) => void): Promise<BrowserCompressor> {
  if (cached?.modelId === modelId) return cached.promise;
  const promise = load(modelId, onProgress);
  cached = { modelId, promise };
  promise.catch(() => {
    if (cached?.promise === promise) cached = null;
  });
  return promise;
}
