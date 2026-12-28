import type { FiscalMode } from "./fiscalTypes";

export interface ShouldRunCheckoutFiscalParams {
  skipFiscal: boolean;
  fiscalMode: FiscalMode;
  solicitaComprobante: boolean;
  canEmitDefaultConsumo: boolean;
  tenantId: string | null | undefined;
}

export interface CheckoutSkipFiscalToggleEffects {
  itbisEnabled: boolean;
  clearSolicitaComprobante: boolean;
}

/** Business settings that decide how a sale without receipt starts. */
export interface SkipFiscalDefaults {
  skipByDefault: boolean;
  itbisByDefault: boolean;
}

/**
 * ITBIS for a sale without receipt. A business that sells without receipt by default gets its own
 * ITBIS setting; for the rest, "Sin comprobante" is a one-off exception that leaves ITBIS out.
 */
export function resolveItbisWithoutReceipt(defaults: SkipFiscalDefaults): boolean {
  return defaults.skipByDefault && defaults.itbisByDefault;
}

/**
 * Resolves state toggles when the user switches "Sin comprobante".
 * - Skip ON (true): ITBIS follows resolveItbisWithoutReceipt and "Solicita comprobante" is cleared.
 * - Skip OFF (false): ITBIS turns back ON and "Solicita comprobante" is preserved.
 */
export function resolveTogglesAfterSkipChange(
  nextSkipFiscal: boolean,
  defaults: SkipFiscalDefaults
): CheckoutSkipFiscalToggleEffects {
  if (nextSkipFiscal) {
    return {
      itbisEnabled: resolveItbisWithoutReceipt(defaults),
      clearSolicitaComprobante: true,
    };
  }
  return {
    itbisEnabled: true,
    clearSolicitaComprobante: false,
  };
}

/**
 * Resolves the initial value of the per-sale "Sin comprobante" switch from the
 * business setting `sin_comprobante_por_defecto`. Missing or non-true values mean OFF,
 * so businesses that never configured it keep billing fiscal receipts.
 */
export function resolveInitialSkipFiscal(defaultSkip: boolean | null | undefined): boolean {
  return defaultSkip === true;
}

/**
 * Determines whether checkout should invoke the fiscal engine to emit an NCF or e-NCF.
 *
 * Returns false when skipFiscal is true, tenantId is missing, or fiscalMode is "internal_receipt".
 * Otherwise returns true if either solicitaComprobante or canEmitDefaultConsumo is enabled.
 */
export function shouldRunCheckoutFiscal(params: ShouldRunCheckoutFiscalParams): boolean {
  if (params.skipFiscal) {
    return false;
  }
  if (!params.tenantId) {
    return false;
  }
  if (params.fiscalMode === "internal_receipt") {
    return false;
  }
  return Boolean(params.solicitaComprobante || params.canEmitDefaultConsumo);
}
