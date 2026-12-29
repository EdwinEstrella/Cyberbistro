import { describe, expect, it, vi } from "vitest";
import { createSingleFlight } from "./singleFlight";

describe("createSingleFlight", () => {
  it("runs once when a held key fires many calls before the first one finishes", async () => {
    const runOnce = createSingleFlight();
    let finish!: () => void;
    const task = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));

    const calls = Array.from({ length: 184 }, () => runOnce(task));
    finish();

    expect((await Promise.all(calls)).filter(Boolean)).toHaveLength(1);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("allows a new attempt after a failure", async () => {
    const runOnce = createSingleFlight();
    await expect(runOnce(async () => { throw new Error("sin conexión"); })).rejects.toThrow("sin conexión");
    await expect(runOnce(async () => {})).resolves.toBe(true);
  });
});
