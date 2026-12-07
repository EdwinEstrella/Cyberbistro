import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWebVersionManifest, watchWebVersion } from "./webVersionWatcher";

function okFetch(body: unknown) {
  return vi.fn(async () => ({ ok: true, json: async () => body }) as unknown as Response);
}

describe("fetchWebVersionManifest", () => {
  it("bypasses every cache and reads the manifest", async () => {
    const fetchImpl = okFetch({ version: "12.1.60", buildId: "b2" });
    const manifest = await fetchWebVersionManifest("https://app.test/", fetchImpl, 123);

    expect(manifest).toEqual({ version: "12.1.60", buildId: "b2" });
    expect(fetchImpl).toHaveBeenCalledWith("https://app.test/version.json?t=123", { cache: "no-store" });
  });

  it("returns null on HTTP errors, network errors and bad JSON", async () => {
    const notFound = vi.fn(async () => ({ ok: false, json: async () => ({}) }) as unknown as Response);
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const badJson = vi.fn(async () => ({ ok: true, json: async () => { throw new SyntaxError("x"); } }) as unknown as Response);

    await expect(fetchWebVersionManifest("https://app.test/", notFound, 1)).resolves.toBeNull();
    await expect(fetchWebVersionManifest("https://app.test/", offline, 1)).resolves.toBeNull();
    await expect(fetchWebVersionManifest("https://app.test/", badJson, 1)).resolves.toBeNull();
  });
});

describe("watchWebVersion", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports a new deploy once, on the poll after it appears", async () => {
    vi.useFakeTimers();
    let deployed = "b1";
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ version: "12.1.60", buildId: deployed }) }) as unknown as Response);
    const onNewVersion = vi.fn();

    const stop = watchWebVersion({ currentBuildId: "b1", baseUrl: "https://app.test/", intervalMs: 1000, fetchImpl, onNewVersion });

    await vi.advanceTimersByTimeAsync(1000);
    expect(onNewVersion).not.toHaveBeenCalled();

    deployed = "b2";
    await vi.advanceTimersByTimeAsync(1000);
    expect(onNewVersion).toHaveBeenCalledTimes(1);
    expect(onNewVersion).toHaveBeenCalledWith({ version: "12.1.60", buildId: "b2" });

    await vi.advanceTimersByTimeAsync(5000);
    expect(onNewVersion).toHaveBeenCalledTimes(1);
    stop();
  });

  it("does nothing without a known current build", async () => {
    vi.useFakeTimers();
    const fetchImpl = okFetch({ version: "12.1.60", buildId: "b2" });
    const onNewVersion = vi.fn();

    const stop = watchWebVersion({ currentBuildId: "", baseUrl: "https://app.test/", intervalMs: 1000, fetchImpl, onNewVersion });
    await vi.advanceTimersByTimeAsync(5000);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(onNewVersion).not.toHaveBeenCalled();
    stop();
  });

  it("stops polling once stopped", async () => {
    vi.useFakeTimers();
    const fetchImpl = okFetch({ version: "12.1.60", buildId: "b1" });
    const stop = watchWebVersion({ currentBuildId: "b1", baseUrl: "https://app.test/", intervalMs: 1000, fetchImpl, onNewVersion: vi.fn() });

    await vi.advanceTimersByTimeAsync(2000);
    const calls = fetchImpl.mock.calls.length;
    stop();
    await vi.advanceTimersByTimeAsync(5000);

    expect(fetchImpl.mock.calls.length).toBe(calls);
  });
});
