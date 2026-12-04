// Fixed verdict reasons shared by the audit and the local rule check. No imports, so browser code can use them.

export const REASONS = {
  verbatim: "Kept verbatim (code or markup)",
  omitted: "Compressor returned no text; original kept",
  emptyDecoded: "Read-back returned nothing",
  judgeUnavailable: "Judge unavailable; original kept",
} as const;
