import { describe, expect, it } from "vitest";
import { clientIp, RateLimiter } from "../lib/rateLimit";

const HOUR = 3_600_000;

describe("RateLimiter", () => {
  it("allows the limit, blocks the next with the right retry time, then slides", () => {
    const rl = new RateLimiter(10, HOUR);
    const t0 = 1_000_000;
    for (let i = 0; i < 10; i++) expect(rl.check("ip", t0 + i * 1000)).toEqual({ ok: true });
    expect(rl.check("ip", t0 + 60_000)).toEqual({ ok: false, retryAfterSeconds: 3540 });
    expect(rl.check("other", t0 + 60_000)).toEqual({ ok: true });
    expect(rl.check("ip", t0 + HOUR + 1)).toEqual({ ok: true }); // first hit expired
    expect(rl.check("ip", t0 + HOUR + 2).ok).toBe(false);
  });
});

describe("clientIp", () => {
  it("uses the first x-forwarded-for entry, then x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
