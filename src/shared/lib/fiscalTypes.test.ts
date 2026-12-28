import { describe, expect, it } from "vitest";
import {
  ECF_FISCAL_STATUSES,
  FISCAL_MODES,
  isEcfFiscalStatus,
  isFiscalMode,
  normalizeFiscalMode,
} from "./fiscalTypes";

describe("fiscalTypes", () => {
  it("defines the explicit fiscal modes accepted by tenant configuration", () => {
    expect(FISCAL_MODES).toEqual(["internal_receipt", "dgii_ecf"]);
    expect(isFiscalMode("dgii_ecf")).toBe(true);
    expect(isFiscalMode("ncf")).toBe(false);
  });

  it("treats the retired B-series mode and unknown values as internal receipts", () => {
    for (const mode of [null, undefined, "not-a-mode", "ncf_legacy"]) {
      expect(normalizeFiscalMode(mode)).toBe("internal_receipt");
    }
    expect(normalizeFiscalMode("dgii_ecf")).toBe("dgii_ecf");
  });

  it("keeps e-CF lifecycle statuses separate from payment and generic sync states", () => {
    expect(ECF_FISCAL_STATUSES).toEqual([
      "pending_offline",
      "pending_sync",
      "queued",
      "signed",
      "submitted",
      "accepted",
      "rejected",
      "retryable_error",
      "terminal_error",
      "pending_configuration",
    ]);
    expect(isEcfFiscalStatus("accepted")).toBe(true);
    expect(isEcfFiscalStatus("pagada")).toBe(false);
    expect(isEcfFiscalStatus("synced")).toBe(false);
  });
});
