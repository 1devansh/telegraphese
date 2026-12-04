import { describe, expect, it, vi } from "vitest";
import { bindAnchor, emitKey, onKey, setAnchor, type KeyEvent } from "../../lib/client/keyBus";

describe("keyBus", () => {
  it("delivers events in order to every subscriber", () => {
    const seen: KeyEvent[] = [];
    const other = vi.fn();
    const off = onKey((e) => seen.push(e));
    const offOther = onKey(other);
    emitKey({ type: "down", t: 1 });
    emitKey({ type: "up", t: 2 });
    off();
    offOther();
    expect(seen).toEqual([
      { type: "down", t: 1 },
      { type: "up", t: 2 },
    ]);
    expect(other).toHaveBeenCalledTimes(2);
  });

  it("stops delivering after unsubscribe and tolerates unsubscribing during dispatch", () => {
    const later = vi.fn();
    const off = onKey(() => off());
    const offLater = onKey(later);
    emitKey({ type: "down", t: 0 });
    emitKey({ type: "up", t: 1 });
    expect(later).toHaveBeenCalledTimes(2);
    offLater();
    offLater();
    emitKey({ type: "sos", t: 2 });
    expect(later).toHaveBeenCalledTimes(2);
  });
});
describe("anchors", () => {
  const target = () => ({ style: { transform: "" }, dataset: {} as Record<string, string | undefined> });

  it("writes the position to bound elements and clears it when hidden", () => {
    const el = target();
    const off = bindAnchor("knob", el);
    expect(el.dataset.anchored).toBe("false");
    setAnchor("knob", 12.34, 56, true);
    expect(el.style.transform).toBe("translate3d(12.3px, 56.0px, 0)");
    expect(el.dataset.anchored).toBe("true");
    setAnchor("knob", 0, 0, false);
    expect(el.style.transform).toBe("");
    expect(el.dataset.anchored).toBe("false");
    off();
  });

  it("applies the current state on bind and stops after unbind", () => {
    setAnchor("base", 1, 2, true);
    const el = target();
    const off = bindAnchor("base", el);
    expect(el.style.transform).toBe("translate3d(1.0px, 2.0px, 0)");
    off();
    setAnchor("base", 5, 5, true);
    expect(el.style.transform).toBe("translate3d(1.0px, 2.0px, 0)");
    setAnchor("base", 0, 0, false);
  });

  it("keeps anchors independent", () => {
    const knob = target();
    const offKnob = bindAnchor("knob", knob);
    setAnchor("base", 9, 9, true);
    expect(knob.dataset.anchored).toBe("false");
    offKnob();
    setAnchor("base", 0, 0, false);
  });
});