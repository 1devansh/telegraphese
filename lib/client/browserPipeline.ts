// Free mode, entirely in the visitor's browser: split, trained-model compress, offline rule
// check, restore and receipt, with locally estimated token counts. No request to our API.

import { estimateTokens } from "../local/estimateTokens";
import { finishRun } from "../pipeline/finish";
import { ruleVerdict } from "../pipeline/local";
import { priceFor } from "../pricing";
import { split } from "../sentences";
import type { BrowserModelInfo, PipelineEvent, PipelineResult, Segment } from "../types";
import { loadBrowserCompressor, type LoadProgress } from "./browserCompressor";

export { loadBrowserCompressor, type BrowserCompressor, type LoadProgress } from "./browserCompressor";

export type SegmentCompressor = (segments: Segment[]) => Promise<Map<number, string>>;

export type BrowserFreeDeps = {
  compress: SegmentCompressor;
  /** The trained model's id, for the receipt. */
  compressorModel: string;
  /** The Claude model the receipt prices the saving at. */
  model: string;
};

/** Runs the free pipeline locally and emits the same events as a server run. Compressor errors propagate. */
export async function runBrowserFree(text: string, deps: BrowserFreeDeps, onEvent: (e: PipelineEvent) => void = () => {}): Promise<PipelineResult> {
  const { segments, trailing } = split(text);
  onEvent({ type: "split", segments, trailing });

  const out = await deps.compress(segments);
  const compressed = new Map(segments.map((s) => [s.id, s.kind === "verbatim" ? s.text : (out.get(s.id) ?? s.text)]));
  onEvent({ type: "compress", compressed: segments.map((s) => ({ id: s.id, compressed: compressed.get(s.id)! })) });

  const verdicts = segments.map((s) => ruleVerdict(s, compressed.get(s.id)!));
  onEvent({ type: "audit", verdicts });

  return finishRun(
    {
      text,
      mode: "free",
      segments,
      trailing,
      compressed,
      decoded: new Map(),
      verdicts,
      local: { compressor: "model", compressorModel: deps.compressorModel },
      counter: async (t) => estimateTokens(t),
      estimated: true,
      model: deps.model,
      price: priceFor(deps.model),
    },
    onEvent,
  );
}

/** Compresses every segment of `text` for a verified run; verbatim segments keep their text. Keys are segment ids. */
export async function precompress(text: string, compress: SegmentCompressor): Promise<Record<string, string>> {
  const { segments } = split(text);
  const out = await compress(segments);
  return Object.fromEntries(segments.map((s) => [String(s.id), s.kind === "verbatim" ? s.text : (out.get(s.id) ?? s.text)]));
}

/** Give up on loading the browser model after this long, so the office can use the server instead. */
export const BROWSER_LOAD_TIMEOUT_MS = 120_000;
/** A cached model loads at once; the progress line only appears if loading takes longer than this. */
const SHOW_PROGRESS_AFTER_MS = 150;

/** The one-time download line: a size estimate until the byte counts arrive. */
export function loadLine({ loaded, total }: LoadProgress): string {
  const intro = "Loading the compression model (about 65 MB, once; then cached)";
  if (total <= 0) return `${intro}.`;
  const mb = (n: number) => (n / 1_000_000).toFixed(0);
  return `${intro}: ${mb(loaded)} of ${mb(total)} MB.`;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timed out")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export type BrowserRun = {
  info: BrowserModelInfo;
  mode: "free" | "verified";
  text: string;
  /** The progress line to show while the model downloads; null when it is done. */
  onLoadLine: (line: string | null) => void;
  onEvent: (e: PipelineEvent) => void;
  /** False once a newer run has replaced this one. */
  current: () => boolean;
  timeoutMs?: number;
};

/**
 * Loads the model (showing progress the first time) and runs the browser side of a run. A free
 * run finishes here and returns {}; a verified run returns the compressed text for the server.
 * Throws if the model cannot load or run, so the caller can fall back to the server.
 */
export async function runInBrowser(run: BrowserRun): Promise<{ compressed?: Record<string, string> }> {
  let shown = false;
  const showTimer = setTimeout(() => {
    shown = true;
    run.onLoadLine(loadLine({ loaded: 0, total: 0 }));
  }, SHOW_PROGRESS_AFTER_MS);
  let compressor;
  try {
    compressor = await withTimeout(
      loadBrowserCompressor(run.info.id, (p) => {
        shown = true;
        run.onLoadLine(loadLine(p));
      }),
      run.timeoutMs ?? BROWSER_LOAD_TIMEOUT_MS,
    );
  } finally {
    clearTimeout(showTimer);
    if (shown) run.onLoadLine(null);
  }
  if (!run.current()) return {};
  const compress: SegmentCompressor = (segments) => compressor.compress(segments, run.info.rate);
  if (run.mode === "verified") return { compressed: await precompress(run.text, compress) };
  await runBrowserFree(run.text, { compress, compressorModel: compressor.modelId, model: run.info.pricedAs }, (e) => {
    if (run.current()) run.onEvent(e);
  });
  return {};
}