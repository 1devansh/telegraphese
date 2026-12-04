// Receipt maths (design §3.7, R5). Pure. Rounding for display happens in the UI.

import type { Label, ModelPrice, Receipt } from "../types";

export type ReceiptInput = {
  model: string;
  price: ModelPrice | null;
  tokens: { original: number; compressed: number; final: number };
  labels: Label[];
  /** Local modes only: their own fidelity wording, compressor and token-count source. */
  fidelityLabel?: string;
  compressor?: Receipt["compressor"];
  tokensEstimated?: boolean;
  compressorModel?: string;
  compressorFallback?: boolean;
};

export function buildReceipt({ model, price, tokens, labels, fidelityLabel, compressor, tokensEstimated, compressorModel, compressorFallback }: ReceiptInput): Receipt {
  const saved = Math.max(0, tokens.original - tokens.final);
  const raw = tokens.original > 0 ? (saved / tokens.original) * 100 : 0;
  const percentSaved = Math.min(100, Math.max(0, Math.round(raw * 10) / 10));
  const dollarsSavedPerCall = price ? (saved * price.inputPerMTok) / 1e6 : null;
  const dollarsSavedPer1000 = dollarsSavedPerCall === null ? null : dollarsSavedPerCall * 1000;

  const counts: Record<Label, number> = { SAFE: 0, RISKY: 0, LOST: 0 };
  for (const l of labels) counts[l]++;

  return {
    model,
    price,
    tokens,
    percentSaved,
    dollarsSavedPerCall,
    dollarsSavedPer1000,
    counts,
    fidelityLabel: fidelityLabel ?? `LLM-judged: ${counts.SAFE} of ${labels.length} segments SAFE`,
    ...(compressor ? { compressor } : {}),
    ...(compressorModel ? { compressorModel } : {}),
    ...(compressorFallback ? { compressorFallback } : {}),
    ...(tokensEstimated !== undefined ? { tokensEstimated } : {}),
  };
}
