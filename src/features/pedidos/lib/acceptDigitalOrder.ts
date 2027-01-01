import { supabase } from "../../../shared/lib/supabase";
import { printDispatchSlip } from "../../../shared/lib/dispatchSlip";
import { tableOrderBlockedReason } from "../../cierre/lib/openCycle";
import { printKitchenComanda } from "../../dashboard/lib/printKitchenComanda";
import { mapAcceptOrderError } from "./acceptOrderErrors";
import { buildComandaItemsFromOrderItems, buildComandaNotas } from "./comandaLines";
import { buildConsumosFromOrderItems, extractOrderLinkInfo, getActiveItems } from "./orderItems";
import type { DigitalOrder, DigitalOrderItem } from "./pedidosTypes";

export type AcceptDigitalOrderResult =
  | { ok: true; comandaId: string | null; message: string | null }
  | { ok: false; message: string };

interface AcceptDigitalOrderInput {
  order: DigitalOrder;
  /** Lines of this order; cancelled ones are ignored. */
  items: DigitalOrderItem[];
  tenantId: string;
  sucursalId: string;
  kitchenEnabled: boolean;
}

/**
 * Accepts a pending digital order and prints it on THIS computer with its own printer settings.
 *
 * The pending -> accepted claim is atomic, so with several registers open only the one that
 * wins creates the comanda and prints; the others get "ya fue procesado por otra persona".
 */
export async function acceptDigitalOrder(input: AcceptDigitalOrderInput): Promise<AcceptDigitalOrderResult> {
  const { order, tenantId, sucursalId, kitchenEnabled } = input;
  const activeLines = getActiveItems(input.items.filter((item) => item.order_id === order.id));
  const isCompany = order.order_type === "company";
  const isInStore = order.order_type === "in_store" && order.mesa_numero !== null;
  const companyName = isCompany ? extractOrderLinkInfo(order).companyName : null;

  if (isInStore) {
    const blocked = await tableOrderBlockedReason(tenantId, sucursalId);
    if (blocked) return { ok: false, message: blocked };
  }

  const claimError = isCompany ? await claimCompanyOrder(order) : await claimOrder(order, sucursalId);
  if (claimError) return { ok: false, message: claimError };

  const comandaItems = buildComandaItemsFromOrderItems(activeLines);
  const comandaNotas = buildComandaNotas(order, companyName);

  let comanda: Record<string, unknown> | null = null;
  if (kitchenEnabled) {
    const { data, error } = await supabase
      .from("comandas")
      .insert({
        tenant_id: tenantId,
        sucursal_id: sucursalId,
        estado: "pendiente",
        creado_por: "digital",
        notas: comandaNotas,
        items: comandaItems,
        ...(isInStore ? { mesa_numero: order.mesa_numero } : {}),
      })
      .select("*")
      .single();

    if (error || !data) {
      const revertError = isCompany ? await revertCompanyOrder(order) : await revertOrder(order, sucursalId);
      return {
        ok: false,
        message:
          revertError ||
          error?.message ||
          "No se pudo crear la comanda para cocina. El pedido fue revertido a pendiente.",
      };
    }
    comanda = data as Record<string, unknown>;

    const { error: linkError } = await supabase
      .from("digital_orders")
      .update({ comanda_id: comanda.id })
      .eq("id", order.id);
    if (linkError) console.warn("[Pedidos] Error vinculando comanda_id a digital_order:", linkError);
  }
  const comandaId = comanda ? String(comanda.id) : null;

  // Company orders are charged via CxC and takeout at the register: only tables get consumos.
  if (isInStore && activeLines.length > 0) {
    const { error: consumosError } = await supabase.from("consumos").insert(
      buildConsumosFromOrderItems(activeLines, {
        tenantId,
        sucursalId,
        comandaId,
        mesaNumero: order.mesa_numero,
        kitchenEnabled,
      })
    );

    if (consumosError) {
      if (comandaId) {
        const { error: comandaDeleteError } = await supabase.from("comandas").delete().eq("id", comandaId);
        if (comandaDeleteError) {
          return {
            ok: false,
            message: `Consumos fallaron y la comanda no pudo eliminarse (ID: ${comandaId}). El pedido queda aceptado. Intervención manual requerida.`,
          };
        }
      }
      const revertError = await revertOrder(order, sucursalId);
      return {
        ok: false,
        message:
          revertError ||
          consumosError.message ||
          "No se pudieron registrar los consumos. El pedido fue revertido a pendiente.",
      };
    }
  }

  // Printing never blocks the sale: the order is already accepted at this point.
  if (comanda) {
    void printKitchenComanda(tenantId, comanda).catch((e) => console.warn("Impresión comanda digital:", e));
  } else {
    void printDispatchSlip(tenantId, {
      id: order.id,
      numero_pedido: order.numero_pedido ?? null,
      mesa_numero: isCompany ? null : isInStore ? order.mesa_numero : 0,
      ...(isCompany ? { mesa_label: companyName || "Empresarial" } : {}),
      items: comandaItems,
      notas: comandaNotas,
      created_at: order.created_at,
    }).catch((e) => console.warn("Impresión papelito digital:", e));
  }

  return {
    ok: true,
    comandaId,
    message: isCompany ? `Pedido aceptado y cargado a la cuenta de ${companyName || "la empresa"}.` : null,
  };
}

async function claimOrder(order: DigitalOrder, sucursalId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("digital_orders")
    .update({ status: "accepted", accepted_at: new Date().toISOString(), rejection_reason: null })
    .eq("id", order.id)
    .eq("status", "pending")
    .eq("tenant_id", order.tenant_id)
    .eq("sucursal_id", sucursalId)
    .select("id")
    .maybeSingle();
  if (error) return mapAcceptOrderError(error);
  return data ? null : mapAcceptOrderError("ORDER_NOT_PENDING");
}

/** Claims the order and creates the company's debt in one transaction. */
async function claimCompanyOrder(order: DigitalOrder): Promise<string | null> {
  const { error } = await supabase.rpc("accept_company_digital_order", { p_order_id: order.id });
  return error ? mapAcceptOrderError(error) : null;
}

async function revertOrder(order: DigitalOrder, sucursalId: string): Promise<string | null> {
  const { error } = await supabase
    .from("digital_orders")
    .update({ status: "pending", accepted_at: null, comanda_id: null })
    .eq("id", order.id)
    .eq("tenant_id", order.tenant_id)
    .eq("sucursal_id", sucursalId);
  return error ? mapAcceptOrderError(error) : null;
}

async function revertCompanyOrder(order: DigitalOrder): Promise<string | null> {
  const { error } = await supabase.rpc("revert_company_digital_order_accept", { p_order_id: order.id });
  return error ? mapAcceptOrderError(error) : null;
}
