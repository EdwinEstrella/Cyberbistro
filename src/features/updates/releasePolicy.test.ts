import { describe, expect, it, vi } from "vitest";
import { MIN_VERSION_CACHE_KEY, loadMinimumDesktopVersion, type ReleasePolicyStorage } from "./releasePolicy";

function memoryStorage(initial: Record<string, string> = {}): ReleasePolicyStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe("loadMinimumDesktopVersion", () => {
  it("returns the cloud minimum and caches it", async () => {
    const storage = memoryStorage();
    const fetchPolicy = vi.fn(async () => ({ min_desktop_version: "12.1.61" }));

    await expect(loadMinimumDesktopVersion({ fetchPolicy, storage })).resolves.toBe("12.1.61");
    expect(storage.data[MIN_VERSION_CACHE_KEY]).toBe("12.1.61");
  });

  it("falls back to the last-known minimum when the cloud is unreachable", async () => {
    const storage = memoryStorage({ [MIN_VERSION_CACHE_KEY]: "12.1.61" });
    const fetchPolicy = vi.fn(async () => {
      throw new Error("offline");
    });

    await expect(loadMinimumDesktopVersion({ fetchPolicy, storage })).resolves.toBe("12.1.61");
  });

  it("returns null with no policy and no cache, so nobody is forced", async () => {
    const storage = memoryStorage();
    const fetchPolicy = vi.fn(async () => null);

    await expect(loadMinimumDesktopVersion({ fetchPolicy, storage })).resolves.toBeNull();
  });

  it("ignores an invalid cloud value and keeps the last-known one", async () => {
    const storage = memoryStorage({ [MIN_VERSION_CACHE_KEY]: "12.1.60" });
    const fetchPolicy = vi.fn(async () => ({ min_desktop_version: "latest" }));

    await expect(loadMinimumDesktopVersion({ fetchPolicy, storage })).resolves.toBe("12.1.60");
    expect(storage.data[MIN_VERSION_CACHE_KEY]).toBe("12.1.60");
  });

  it("lowering the minimum in the cloud releases a cached higher one", async () => {
    const storage = memoryStorage({ [MIN_VERSION_CACHE_KEY]: "12.1.61" });
    const fetchPolicy = vi.fn(async () => ({ min_desktop_version: "0.0.0" }));

    await expect(loadMinimumDesktopVersion({ fetchPolicy, storage })).resolves.toBe("0.0.0");
    expect(storage.data[MIN_VERSION_CACHE_KEY]).toBe("0.0.0");
  });

  it("survives a storage that throws (private mode, quota)", async () => {
    const storage: ReleasePolicyStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    const fetchPolicy = vi.fn(async () => ({ min_desktop_version: "12.1.61" }));

    await expect(loadMinimumDesktopVersion({ fetchPolicy, storage })).resolves.toBe("12.1.61");
  });
});
