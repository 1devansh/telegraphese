import type { PipelineEvent } from "../types";

/** Yields one parsed event per line of an NDJSON response body. Lines may span chunks. */
export async function* readNdjson(res: Response): AsyncGenerator<PipelineEvent> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield JSON.parse(line) as PipelineEvent;
    }
    if (done) break;
  }
  if (buffer.trim()) yield JSON.parse(buffer) as PipelineEvent;
}
