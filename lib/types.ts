// Shared types. Everything in the pipeline is aligned by segment id.

export type SegmentKind = "sentence" | "list" | "heading" | "verbatim";

/** One unit from the deterministic splitter. `prefix` is the separator before `text`. */
export type Segment = { id: number; text: string; kind: SegmentKind; prefix: string };
export type SplitResult = { segments: Segment[]; trailing: string };

export type Compressed = { id: number; compressed: string };
export type Decoded = { id: number; decoded: string };
export type Label = "SAFE" | "RISKY" | "LOST";
export type Verdict = { id: number; label: Label; reason: string };
export type Used = "compressed" | "original";

export type SegmentResult = {
  id: number;
  kind: SegmentKind;
  prefix: string;
  original: string;
  compressed: string;
  /** null when the segment was not sent to read-back (verbatim or omitted by the compressor). */
  decoded: string | null;
  label: Label;
  reason: string;
  used: Used;
};

/** Which compressor and meaning check a run uses. "claude" is the default three-call pipeline. */
export type Mode = "claude" | "free" | "verified";

export type ModelPrice = { inputPerMTok: number; outputPerMTok: number };

/** What the browser needs to run the trained compressor itself: no secrets, only public ids and the keep rate. */
export type BrowserModelInfo = {
  /** Hugging Face model id of the trained compressor. */
  id: string;
  /** Share of words to keep. */
  rate: number;
  /** The Claude model whose input price the receipt uses. */
  pricedAs: string;
};

export type Receipt = {
  model: string;
  price: ModelPrice | null;
  tokens: { original: number; compressed: number; final: number };
  percentSaved: number;
  dollarsSavedPerCall: number | null;
  dollarsSavedPer1000: number | null;
  counts: Record<Label, number>;
  fidelityLabel: string;
  /** Who compressed the text. Missing (older fixtures) means "claude". */
  compressor?: "claude" | "rules" | "model";
  /** The trained compressor's model id, when it compressed the text. */
  compressorModel?: string;
  /** True when the trained compressor was configured but failed, so the rules compressed instead. */
  compressorFallback?: boolean;
  /** True when token counts are a local estimate, not Claude's counter. Missing means false. */
  tokensEstimated?: boolean;
};

export type PipelineResult = {
  model: string;
  /** Missing (older fixtures) means "claude". */
  mode?: Mode;
  segments: SegmentResult[];
  trailing: string;
  compressedText: string;
  finalText: string;
  finalGuardApplied: boolean;
  receipt: Receipt;
};

export type Stage = "split" | "compress" | "readBack" | "audit" | "restore" | "receipt";
export type ErrorCode = "refusal" | "max_tokens" | "api_error" | "bad_output";

export type PipelineEvent =
  | { type: "split"; segments: Segment[]; trailing: string }
  | { type: "compress"; compressed: Compressed[] }
  | { type: "readBack"; decoded: Decoded[] }
  | { type: "audit"; verdicts: Verdict[] }
  | { type: "restore"; used: { id: number; used: Used }[]; finalText: string }
  | { type: "result"; result: PipelineResult }
  | { type: "error"; stage: Stage; code: ErrorCode; message: string };

export type SampleFixture = {
  id: string;
  title: string;
  description: string;
  text: string;
  /** null until `npm run record` has produced a real run. */
  recorded: { at: string; model: string; result: PipelineResult } | null;
};
