import { describe, expect, it } from "vitest";
import {
  MANDATORY_RECHECK_MS,
  compareVersions,
  isBelowMinimum,
  mandatoryRecheckDelay,
  resolveMandatoryUpdate,
  shouldRequestMandatoryCheck,
} from "./minimumVersion";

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

describe("mandatory update checks", () => {
  it("asks the updater to check only while pending and the updater is idle or failed", () => {
    expect(shouldRequestMandatoryCheck({ mandatoryUpdate: "pending", phase: "idle" })).toBe(true);
    expect(shouldRequestMandatoryCheck({ mandatoryUpdate: "pending", phase: "error" })).toBe(true);
    for (const phase of ["checking", "available", "downloading", "ready"] as const) {
      expect(shouldRequestMandatoryCheck({ mandatoryUpdate: "pending", phase })).toBe(false);
    }
    expect(shouldRequestMandatoryCheck({ mandatoryUpdate: "none", phase: "idle" })).toBe(false);
    expect(shouldRequestMandatoryCheck({ mandatoryUpdate: "blocking", phase: "ready" })).toBe(false);
  });

  it("checks at once the first time, then at most every recheck interval", () => {
    const now = 1_000_000_000;
    expect(mandatoryRecheckDelay(0, now)).toBe(0);
    expect(mandatoryRecheckDelay(now - 60_000, now)).toBe(MANDATORY_RECHECK_MS - 60_000);
    expect(mandatoryRecheckDelay(now - MANDATORY_RECHECK_MS - 1, now)).toBe(0);
  });
});
