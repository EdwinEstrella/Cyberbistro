import { describe, expect, it } from "vitest";
import {
  UPDATE_SNOOZE_MS,
  isNewWebBuild,
  parseWebVersionManifest,
  shouldAutoOpenUpdateModal,
  snoozeUntil,
} from "./updateModalPolicy";

const NOW = 1_800_000_000_000;

describe("shouldAutoOpenUpdateModal", () => {
  it("opens as soon as an update is ready and nothing was snoozed", () => {
    expect(shouldAutoOpenUpdateModal({ phase: "ready", snoozedUntil: null, now: NOW })).toBe(true);
  });

  it("stays closed while the user's 'later' snooze is running", () => {
    expect(
      shouldAutoOpenUpdateModal({ phase: "ready", snoozedUntil: NOW + 1, now: NOW })
    ).toBe(false);
  });

  it("opens again once the snooze has expired", () => {
    expect(shouldAutoOpenUpdateModal({ phase: "ready", snoozedUntil: NOW, now: NOW })).toBe(true);
  });

  it.each(["idle", "unsupported", "checking", "available", "downloading", "error"] as const)(
    "never interrupts the user on phase %s",
    (phase) => {
      expect(shouldAutoOpenUpdateModal({ phase, snoozedUntil: null, now: NOW })).toBe(false);
    }
  );
});

describe("snoozeUntil", () => {
  it("reminds again two hours later", () => {
    expect(UPDATE_SNOOZE_MS).toBe(2 * 60 * 60 * 1000);
    expect(snoozeUntil(NOW)).toBe(NOW + UPDATE_SNOOZE_MS);
  });
});

describe("parseWebVersionManifest", () => {
  it("reads version and buildId", () => {
    expect(parseWebVersionManifest({ version: "12.1.60", buildId: "abc" })).toEqual({
      version: "12.1.60",
      buildId: "abc",
    });
  });

  it.each([null, "x", 42, {}, { version: "1" }, { buildId: "" }, { version: 1, buildId: "a" }])(
    "rejects malformed manifest %j",
    (raw) => {
      expect(parseWebVersionManifest(raw)).toBeNull();
    }
  );
});

describe("isNewWebBuild", () => {
  it("detects a different deployed build", () => {
    expect(isNewWebBuild("build-1", { version: "12.1.60", buildId: "build-2" })).toBe(true);
  });

  it("ignores the build that is already running", () => {
    expect(isNewWebBuild("build-1", { version: "12.1.60", buildId: "build-1" })).toBe(false);
  });

  it("never fires without a known current build (dev server, tests)", () => {
    expect(isNewWebBuild("", { version: "12.1.60", buildId: "build-2" })).toBe(false);
  });

  it("never fires without a readable manifest", () => {
    expect(isNewWebBuild("build-1", null)).toBe(false);
  });
});
