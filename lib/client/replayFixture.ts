// Turns a stored PipelineResult back into the live event sequence (design §7.3).

import type { PipelineEvent, PipelineResult } from "../types";

export function replayEvents(result: PipelineResult): PipelineEvent[] {
  const segs = result.segments;
  return [
    {
      type: "split",
      segments: segs.map(({ id, original, kind, prefix }) => ({ id, text: original, kind, prefix })),
      trailing: result.trailing,
    },
    { type: "compress", compressed: segs.map(({ id, compressed }) => ({ id, compressed })) },
    {
      type: "readBack",
      decoded: segs.filter((s) => s.decoded !== null).map(({ id, decoded }) => ({ id, decoded: decoded! })),
    },
    { type: "audit", verdicts: segs.map(({ id, label, reason }) => ({ id, label, reason })) },
    { type: "restore", used: segs.map(({ id, used }) => ({ id, used })), finalText: result.finalText },
    { type: "result", result },
  ];
}
