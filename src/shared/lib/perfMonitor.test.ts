import { beforeEach, describe, expect, it } from "vitest";
import { clearPerfSamples, describeRequest, measureRequest, percentile, rateSpeed, recordRequest, summarizePerf } from "./perfMonitor";

describe("perfMonitor", () => {
  beforeEach(clearPerfSamples);

  it("names requests without leaking filters", () => {
    expect(describeRequest("https://x.co/rest/v1/facturas?tenant_id=eq.secret", "get")).toBe("GET facturas");
    expect(describeRequest("https://x.co/rest/v1/rpc/cloudix_commit_checkout", "POST")).toBe("función cloudix_commit_checkout");
    expect(describeRequest("https://x.co/auth/v1/token?grant_type=password", "POST")).toBe("auth token");
  });

  it("computes nearest-rank percentiles", () => {
    const values = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(percentile(values, 0.5)).toBe(50);
    expect(percentile(values, 0.95)).toBe(95);
    expect(percentile([], 0.5)).toBe(0);
  });

  it("groups by operation, slowest first", () => {
    recordRequest({ name: "a", ms: 10, ok: true, at: 1 });
    recordRequest({ name: "b", ms: 900, ok: false, at: 2 });
    const { overall, rows } = summarizePerf();
    expect(rows.map((row) => row.name)).toEqual(["b", "a"]);
    expect(overall).toMatchObject({ count: 2, errors: 1, max: 900 });
  });

  it("keeps a bounded history", () => {
    for (let i = 0; i < 700; i++) recordRequest({ name: "a", ms: i, ok: true, at: i });
    expect(summarizePerf().overall.count).toBe(500);
  });

  it("records failures and rethrows them", async () => {
    await expect(measureRequest("https://x.co/rest/v1/a", "GET", async () => { throw new Error("red"); })).rejects.toThrow("red");
    expect(summarizePerf().overall).toMatchObject({ count: 1, errors: 1 });
  });

  it("rates speed", () => {
    expect([rateSpeed(300), rateSpeed(800), rateSpeed(801)]).toEqual(["rapido", "aceptable", "lento"]);
  });
});
