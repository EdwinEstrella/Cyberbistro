import { describe, expect, it } from "vitest";
import { compareVersions, isBelowMinimum, resolveMandatoryUpdate } from "./minimumVersion";

describe("compareVersions", () => {
  it("compares numerically, not as text", () => {
    expect(compareVersions("12.1.9", "12.1.10")).toBeLessThan(0);
    expect(compareVersions("12.10.0", "12.9.9")).toBeGreaterThan(0);
    expect(compareVersions("12.1.61", "12.1.61")).toBe(0);
  });

  it("ignores a v prefix and pre-release or build suffixes", () => {
    expect(compareVersions("v12.1.61", "12.1.61")).toBe(0);
    expect(compareVersions("12.1.61-beta.2", "12.1.61")).toBe(0);
  });

  it("returns null for anything that is not x.y.z", () => {
    expect(compareVersions("12.1", "12.1.0")).toBeNull();
    expect(compareVersions("", "12.1.0")).toBeNull();
    expect(compareVersions("12.1.0", "latest")).toBeNull();
  });
});

describe("isBelowMinimum", () => {
  it("is true only when the current version is strictly lower", () => {
    expect(isBelowMinimum("12.1.60", "12.1.61")).toBe(true);
    expect(isBelowMinimum("12.1.61", "12.1.61")).toBe(false);
    expect(isBelowMinimum("12.2.0", "12.1.61")).toBe(false);
  });

  it("never forces an update when either version is unknown or invalid", () => {
    expect(isBelowMinimum("12.1.60", null)).toBe(false);
    expect(isBelowMinimum("", "12.1.61")).toBe(false);
    expect(isBelowMinimum("12.1.60", "garbage")).toBe(false);
  });
});

describe("resolveMandatoryUpdate", () => {
  it("is none when the install meets the minimum", () => {
    expect(resolveMandatoryUpdate({ belowMinimum: false, phase: "ready" })).toBe("none");
  });

  it("blocks only once the update is downloaded and ready to install", () => {
    expect(resolveMandatoryUpdate({ belowMinimum: true, phase: "ready" })).toBe("blocking");
  });

  it("stays pending (usable app) while the update is not downloaded yet", () => {
    for (const phase of ["idle", "checking", "available", "downloading", "error"] as const) {
      expect(resolveMandatoryUpdate({ belowMinimum: true, phase })).toBe("pending");
    }
  });

  it("is none where the app cannot self-update (web, dev)", () => {
    expect(resolveMandatoryUpdate({ belowMinimum: true, phase: "unsupported" })).toBe("none");
  });
});
