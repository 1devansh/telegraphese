import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compress } from "../../lib/pipeline/compress";
import { readBack } from "../../lib/pipeline/readBack";
import { split } from "../../lib/sentences";
import { echo, FakeProvider } from "../helpers/fakeProvider";

describe("compress", () => {
  it("sends only non-verbatim segments, at low effort, as {id, text}", async () => {
    const llm = new FakeProvider({ compress: echo.compress });
    const { segments } = split("Always run the tests.\n\n```sh\nnpm test\n```\n");
    const r = await compress(llm, segments);
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0].effort).toBe("low");
    expect(JSON.parse(llm.requests[0].user)).toEqual([{ id: 1, text: "Always run the tests." }]);
    expect(r.compressed.get(2)).toBe("```sh\nnpm test\n```");
    expect(r.omitted.size).toBe(0);
  });

  it("maps omitted ids to the original text (R1.5)", async () => {
    const llm = new FakeProvider({ compress: () => ({ segments: [{ id: 1, compressed: "A STOP" }, { id: 99, compressed: "x" }] }) });
    const { segments } = split("First one here. Second one here.");
    const r = await compress(llm, segments);
    expect([...r.compressed]).toEqual([
      [1, "A STOP"],
      [2, "Second one here."],
    ]);
    expect([...r.omitted]).toEqual([2]);
  });

  it("makes no call when every segment is verbatim", async () => {
    const llm = new FakeProvider({});
    const r = await compress(llm, split("```\ncode\n```").segments);
    expect(llm.requests).toHaveLength(0);
    expect(r.compressed.get(1)).toBe("```\ncode\n```");
  });
});

describe("readBack", () => {
  it("never sends original text: a sentinel only in the originals never reaches any request (R2.1)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.stringMatching(/^[a-z ]{1,20}$/), { minLength: 1, maxLength: 6 }), async (words) => {
        const SENTINEL = "ZQXSENTINEL";
        const text = words.map((w) => `${SENTINEL} ${w}.`).join(" ");
        const llm = new FakeProvider({
          // The compressor drops the sentinel; read-back must then never see it.
          compress: (_, input) => ({
            segments: (input as { id: number; text: string }[]).map((s) => ({ id: s.id, compressed: s.text.replaceAll(SENTINEL, "").trim() || "X" })),
          }),
          readBack: echo.readBack,
        });
        const { segments } = split(text);
        const c = await compress(llm, segments);
        await readBack(
          llm,
          segments.map((s) => ({ id: s.id, compressed: c.compressed.get(s.id)! })),
        );
        const readBackRequests = llm.requests.filter((r) => r.stage === "readBack");
        expect(readBackRequests).toHaveLength(1);
        expect(JSON.stringify(readBackRequests[0])).not.toContain(SENTINEL);
      }),
      { numRuns: 50 },
    );
  });

  it("decodes missing ids to empty strings and skips the call for no items", async () => {
    const llm = new FakeProvider({ readBack: () => ({ segments: [{ id: 1, decoded: "Use npm." }] }) });
    const r = await readBack(llm, [
      { id: 1, compressed: "USE NPM" },
      { id: 2, compressed: "X" },
    ]);
    expect([...r]).toEqual([
      [1, "Use npm."],
      [2, ""],
    ]);
    expect(await readBack(new FakeProvider({}), [])).toEqual(new Map());
  });
});
