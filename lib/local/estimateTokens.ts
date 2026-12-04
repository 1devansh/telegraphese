// Local token estimate for runs with no access to Claude's counter. About four characters per
// token for English prose; receipts that use it say so (Receipt.tokensEstimated).

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
