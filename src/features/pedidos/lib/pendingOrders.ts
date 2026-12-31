import { supabase } from "../../../shared/lib/supabase";
import { fetchBatchCompanyCreditUsed } from "../../menu-links/lib/creditRepo";
import { wouldExceedCreditLimit } from "../../menu-links/lib/creditLimit";
import { computeActiveTotal, extractOrderLinkInfo } from "./orderItems";
import { sortOrdersForQueue } from "./orderQueue";
import type { DigitalOrder, DigitalOrderItem } from "./pedidosTypes";

export interface PendingOrder {
  order: DigitalOrder;
  items: DigitalOrderItem[];
  /** Accepting it would take the company over its credit limit. */
  overCreditLimit: boolean;
}

/** Orders waiting for an answer in one branch, in the same priority order as the Pedidos screen. */
export async function fetchPendingOrders(tenantId: string, sucursalId: string): Promise<PendingOrder[]> {
  const { data, error } = await supabase
    .from("digital_orders")
    .select(
      `id, tenant_id, customer_name, customer_phone, notes, status, total, created_at,
       order_type, mesa_numero, numero_pedido, sucursal_id, menu_link_id, employee_name, comanda_id,
       delivery_mode, delivery_lat, delivery_lng, delivery_reference,
       menu_links(label, link_type, customer_id, customer:customers(id, name, credit_limit))`
    )
    .eq("tenant_id", tenantId)
    .eq("sucursal_id", sucursalId)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) throw error;

  const orders = sortOrdersForQueue((data ?? []) as unknown as DigitalOrder[]);
  if (orders.length === 0) return [];

  const customerIds = orders
    .filter((order) => order.order_type === "company")
    .map((order) => extractOrderLinkInfo(order).customerId)
    .filter((id): id is string => Boolean(id));

  const [itemsRes, creditUsed] = await Promise.all([
    supabase
      .from("digital_order_items")
      .select("id, order_id, plato_id, name_snapshot, price_snapshot, quantity, subtotal, status, parent_item_id, notes, opciones")
      .in("order_id", orders.map((order) => order.id)),
    customerIds.length > 0
      ? fetchBatchCompanyCreditUsed(tenantId, customerIds).catch(() => ({}) as Record<string, number>)
      : ({} as Record<string, number>),
  ]);
  // Without its lines an order would print an empty comanda, so do not offer it.
  if (itemsRes.error) throw itemsRes.error;
  const allItems = (itemsRes.data ?? []) as unknown as DigitalOrderItem[];

  return orders.map((order) => {
    const items = allItems.filter((item) => item.order_id === order.id);
    const { customerId, creditLimit } = extractOrderLinkInfo(order);
    return {
      order,
      items,
      overCreditLimit:
        order.order_type === "company" &&
        wouldExceedCreditLimit(creditUsed[customerId ?? ""] ?? 0, computeActiveTotal(items), creditLimit),
    };
  });
}
