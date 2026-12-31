import { getLocalFirstStatusSnapshot } from "../../../shared/lib/localFirst";
import { supabase } from "../../../shared/lib/supabase";
import { readLocalCierres } from "./cierresLocal";

export const NO_OPEN_CYCLE_MESSAGE = "La caja está cerrada. Abre la caja en Cierre antes de mandar órdenes a una mesa.";
export const CYCLE_UNKNOWN_MESSAGE = "No se pudo comprobar si la caja está abierta. Revisa la conexión e inténtalo de nuevo.";

type CycleRow = { id?: unknown; closed_at?: unknown; sucursal_id?: unknown };

function isOpenIn(sucursalId: string) {
  return (cycle: CycleRow) =>
    !cycle.closed_at &&
    (cycle.sucursal_id === sucursalId || !cycle.sucursal_id || cycle.sucursal_id === "main-process-default");
}

/** The open cycle of the branch, or null. Throws when it cannot be known. */
async function readOpenCycle(tenantId: string, sucursalId: string): Promise<CycleRow | null> {
  try {
    const { status } = await getLocalFirstStatusSnapshot(tenantId);
    if (status === "history_complete" || status === "ready_history_syncing") {
      return ((await readLocalCierres(tenantId, { sucursalId })) as CycleRow[]).find(isOpenIn(sucursalId)) ?? null;
    }
  } catch { /* fall through to online */ }
  const { data, error } = await supabase
    .from("cierres_operativos")
    .select("id, sucursal_id")
    .eq("tenant_id", tenantId)
    .is("closed_at", null);
  if (error) throw new Error(error.message);
  return ((data ?? []) as CycleRow[]).find(isOpenIn(sucursalId)) ?? null;
}

export async function hasOpenCycle(tenantId: string, sucursalId: string | null): Promise<boolean> {
  if (!sucursalId) return false;
  try {
    return (await readOpenCycle(tenantId, sucursalId)) !== null;
  } catch (error) {
    console.warn("Error checking open cycle:", error);
    return false;
  }
}

/** Id of the open cycle, for money that must land in its drawer. Null when closed or unknown. */
export async function getOpenCycleId(tenantId: string, sucursalId: string | null): Promise<string | null> {
  if (!sucursalId) return null;
  try {
    const cycle = await readOpenCycle(tenantId, sucursalId);
    return cycle?.id ? String(cycle.id) : null;
  } catch (error) {
    console.warn("Error reading open cycle:", error);
    return null;
  }
}

/**
 * A closed cycle can never have an open table: closing already demands every table charged, and this
 * is the other half. Returns why a table order must be refused, or null when it can go ahead.
 */
export async function tableOrderBlockedReason(tenantId: string, sucursalId: string | null): Promise<string | null> {
  if (!sucursalId) return NO_OPEN_CYCLE_MESSAGE;
  try {
    return (await readOpenCycle(tenantId, sucursalId)) ? null : NO_OPEN_CYCLE_MESSAGE;
  } catch (error) {
    console.warn("Error checking open cycle:", error);
    return CYCLE_UNKNOWN_MESSAGE;
  }
}
