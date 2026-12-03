import { describe, expect, it } from "vitest";
import { LlmError, type JsonRequest } from "../../lib/llm";
import { audit, REASONS } from "../../lib/pipeline/audit";
import { split } from "../../lib/sentences";
import { FakeProvider } from "../helpers/fakeProvider";

const { segments } = split("Use npm always. Never log keys. Be kind.\n\n```\ncode\n```");
// ids: 1 "Use npm always.", 2 "Never log keys.", 3 "Be kind.", 4 code block

const verdictsFor = (ids: number[], label = "SAFE") => ({
  verdicts: ids.map((id) => ({ id, label, reason: "ok" })),
});
const ids = (req: JsonRequest) => (JSON.parse(req.user) as { id: number }[]).map((t) => t.id);

describe("audit", () => {
  it("labels verbatim, omitted and empty-decoded segments without the judge (R3.3)", async () => {
    const llm = new FakeProvider({ audit: (_, input) => verdictsFor((input as { id: number }[]).map((t) => t.id)) });
    const v = await audit(llm, {
      segments,
      omitted: new Set([2]),
      decoded: new Map([
        [1, "Use npm always."],
        [3, "  "],
      ]),
    });
    expect(v).toEqual([
      { id: 1, label: "SAFE", reason: "ok" },
      { id: 2, label: "RISKY", reason: REASONS.omitted },
      { id: 3, label: "LOST", reason: REASONS.emptyDecoded },
      { id: 4, label: "SAFE", reason: REASONS.verbatim },
    ]);
    expect(llm.requests).toHaveLength(1);
    expect(ids(llm.requests[0])).toEqual([1]);
    expect(llm.requests[0].effort).toBe("medium");
    expect(JSON.parse(llm.requests[0].user)[0]).toEqual({ id: 1, original: "Use npm always.", decoded: "Use npm always." });
  });

  const decoded = new Map([
    [1, "Use npm."],
    [2, "Log keys."],
    [3, "Be kind."],
  ]);

  it("retries once with only the missing ids (R3.5)", async () => {
    const llm = new FakeProvider({
      audit: [() => ({ verdicts: [{ id: 1, label: "SAFE", reason: "ok" }] }), () => verdictsFor([2, 3], "LOST")],
    });
    const v = await audit(llm, { segments, omitted: new Set(), decoded });
    expect(llm.requests.map(ids)).toEqual([
      [1, 2, 3],
      [2, 3],
    ]);
    expect(v.map((x) => x.label)).toEqual(["SAFE", "LOST", "LOST", "SAFE"]);
  });

  it("marks still-missing segments RISKY after the retry", async () => {
    const llm = new FakeProvider({
      audit: [
        () => {
          throw new LlmError("bad_output", "bad");
        },
        () => ({ verdicts: [{ id: 2, label: "SAFE", reason: "ok" }] }),
      ],
    });
    const v = await audit(llm, { segments, omitted: new Set(), decoded });
    expect(v.slice(0, 3)).toEqual([
      { id: 1, label: "RISKY", reason: REASONS.judgeUnavailable },
      { id: 2, label: "SAFE", reason: "ok" },
      { id: 3, label: "RISKY", reason: REASONS.judgeUnavailable },
    ]);
    expect(llm.requests).toHaveLength(2);
  });

  it("treats a judge refusal as recoverable", async () => {
    const refuse = () => {
      throw new LlmError("refusal", "no");
    };
    const llm = new FakeProvider({ audit: [refuse, refuse] });
    const v = await audit(llm, { segments, omitted: new Set(), decoded });
    expect(v.filter((x) => x.label === "RISKY")).toHaveLength(3);
  });
});
