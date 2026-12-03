import { afterEach, describe, expect, it, vi } from "vitest";
import { currentStage, emitWire, onWire, type WireEvent } from "../../lib/client/wireBus";

afterEach(() => emitWire({ type: "stage", stage: "idle" }));

describe("wireBus", () => {
  it("starts idle", () => {
    expect(currentStage()).toBe("idle");
  });

  it("delivers events to subscribers", () => {
    const seen: WireEvent[] = [];
    const off = onWire((e) => seen.push(e));
    emitWire({ type: "pulse" });
    emitWire({ type: "stage", stage: "compress" });
    off();
    expect(seen).toEqual([{ type: "pulse" }, { type: "stage", stage: "compress" }]);
  });

  it("stops delivering after unsubscribe, without affecting others", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onWire(a);
    const offB = onWire(b);
    offA();
    emitWire({ type: "pulse" });
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    offB();
    offB(); // idempotent
    emitWire({ type: "pulse" });
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("tracks the current stage from stage events only", () => {
    emitWire({ type: "stage", stage: "audit" });
    expect(currentStage()).toBe("audit");
    emitWire({ type: "pulse" });
    expect(currentStage()).toBe("audit");
    emitWire({ type: "stage", stage: "done" });
    expect(currentStage()).toBe("done");
  });

  it("tolerates a listener unsubscribing during dispatch", () => {
    const later = vi.fn();
    const off = onWire(() => off());
    const offLater = onWire(later);
    emitWire({ type: "pulse" });
    expect(later).toHaveBeenCalledTimes(1);
    offLater();
  });
});
