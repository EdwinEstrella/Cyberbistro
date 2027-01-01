import { supabase } from "../../../shared/lib/supabase";
import { mapAcceptOrderError } from "./acceptOrderErrors";
import { mapCancelItemError } from "./cancelItemErrors";
import { appendCancelNoteToComanda } from "./comandaLines";
import { getActiveItems, groupOrderItems } from "./orderItems";
import type { CancelItemRpcResult, DigitalOrder, DigitalOrderItem } from "./pedidosTypes";

export type CancelResult = { ok: true } | { ok: false; message: string };

/**
 * Rejects an order nobody accepted yet. It is kept as "rejected" instead of deleted:
 * only admins may delete, so for a cashier the row silently stayed and came back.
 */
export async function rejectDigitalOrder(order: DigitalOrder, sucursalId: string): Promise<CancelResult> {
  const { data, error } = await supabase
    .from("digital_orders")
    .update({ status: "rejected", rejected_at: new Date().toISOString() })
    .eq("id", order.id)
    .eq("status", "pending")
    .eq("tenant_id", order.tenant_id)
    .eq("sucursal_id", sucursalId)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, message: mapAcceptOrderError(error) };
  return data ? { ok: true } : { ok: false, message: mapAcceptOrderError("ORDER_NOT_PENDING") };
}

/** Takes one dish (with its extras) or one extra out of the order. */
export async function cancelDigitalOrderItem(order: DigitalOrder, item: DigitalOrderItem): Promise<CancelResult> {
  const { error } = await supabase.rpc("cancel_digital_order_item", { p_item_id: item.id });
  if (error) return { ok: false, message: mapCancelItemError(error) };
  if (order.status === "accepted" && item.kind !== "delivery_fee") await noteCancelOnComanda(order, [item.name_snapshot]);
  return { ok: true };
}

/**
 * Cancels a whole accepted order. The database cancels line by line and, with the last one,
 * closes the order and voids the company's debt.
 */
export async function cancelAcceptedOrder(order: DigitalOrder, items: DigitalOrderItem[]): Promise<CancelResult> {
  const lines = groupOrderItems(getActiveItems(items.filter((item) => item.order_id === order.id)));
  const cancelled: string[] = [];
  let failure: string | null = null;
  let closed = false;

  for (const { mainItem } of lines) {
    const { data, error } = await supabase.rpc("cancel_digital_order_item", { p_item_id: mainItem.id });
    if (error) {
      failure = mapCancelItemError(error);
      break;
    }
    if (mainItem.kind !== "delivery_fee") cancelled.push(mainItem.name_snapshot);
    closed = (data as CancelItemRpcResult | null)?.order_status === "rejected";
    // The delivery fee goes with the last dish.
    if (closed) break;
  }

  if (closed) {
    await noteCancelOnComanda(order, ["PEDIDO COMPLETO"]);
    return { ok: true };
  }
  if (cancelled.length > 0) {
    await noteCancelOnComanda(order, cancelled);
    return {
      ok: false,
      message: `Solo se canceló una parte (${cancelled.join(", ")}). ${failure ?? "Revisa lo que queda del pedido."}`,
    };
  }
  return { ok: false, message: failure ?? "Este pedido ya no tiene platos activos." };
}

/** Tells the kitchen, best effort: the cancellation itself is already done. */
async function noteCancelOnComanda(order: DigitalOrder, names: string[]): Promise<void> {
  try {
    const base = supabase.from("comandas").select("id, notas");
    let comanda: { id: string; notas: string | null } | null;
    if (order.comanda_id) {
      comanda = (await base.eq("id", order.comanda_id).maybeSingle()).data as typeof comanda;
    } else {
      // Orders accepted before comanda_id existed are matched by their note.
      const mark = order.numero_pedido !== null ? `#${order.numero_pedido}` : order.customer_name;
      const { data } = await base
        .eq("tenant_id", order.tenant_id)
        .eq("creado_por", "digital")
        .ilike("notas", `%${mark}%`)
        .order("created_at", { ascending: false })
        .limit(1);
      comanda = ((data ?? [])[0] as typeof comanda) ?? null;
    }
    if (!comanda) return;
    const { error } = await supabase
      .from("comandas")
      .update({
        notas: names.reduce<string>((notas, name) => appendCancelNoteToComanda(notas, name), comanda.notas ?? ""),
        updated_at: new Date().toISOString(),
      })
      .eq("id", comanda.id);
    if (error) throw error;
  } catch (e) {
    console.warn("[Pedidos] No se pudo avisar la cancelación en la comanda:", e);
  }
}

/** What the cashier must know before cancelling, beyond the order itself. */
export function getCancelOrderWarning(order: DigitalOrder): string {
  if (order.status === "pending") return "El pedido no se prepara ni se cobra.";
  if (order.order_type === "company") return "También se quita de la cuenta por cobrar de la empresa.";
  if (order.order_type === "in_store") {
    return `Los platos siguen en la cuenta de la mesa ${order.mesa_numero ?? ""}: quítalos también desde Mesas.`;
  }
  return "Si la cocina ya lo está preparando, avísale.";
}
