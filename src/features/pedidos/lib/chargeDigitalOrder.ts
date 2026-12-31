import { supabase } from "../../../shared/lib/supabase";
import { parseOptionSnapshot } from "../../menu/lib/modifiers";
import type { PosCartLine } from "../../pos/lib/cartLines";
import type { OrderCartPlato } from "../../pos/lib/orderWrites";
import { isHomeDeliveryOrder } from "./comandaLines";
import { groupOrderItems } from "./orderItems";
import type { DigitalOrder, DigitalOrderItem } from "./pedidosTypes";

/** Accepted order being charged in Venta. */
export interface OrderToCharge {
  id: string;
  numero: number | null;
  customerName: string;
  isDelivery: boolean;
  items: DigitalOrderItem[];
}

export type LoadOrderToChargeResult = { ok: true; order: OrderToCharge } | { ok: false; message: string };

/** Tables pay with their account and companies on credit: only takeout is charged from the order. */
export function isChargeableOrder(order: Pick<DigitalOrder, "order_type" | "status">): boolean {
  return order.order_type === "takeout" && order.status === "accepted";
}

/** Invoice number of each order already charged. A voided invoice does not count. */
export async function fetchOrderInvoices(tenantId: string, orderIds: string[]): Promise<Map<string, number>> {
  if (orderIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from("facturas")
    .select("digital_order_id, numero_factura")
    .eq("tenant_id", tenantId)
    .in("digital_order_id", orderIds)
    .not("estado", "in", "(cancelada,nota_credito)");
  if (error) throw error;
  const rows = (data ?? []) as { digital_order_id: string; numero_factura: number }[];
  return new Map(rows.map((row) => [row.digital_order_id, row.numero_factura]));
}

export async function loadOrderToCharge(
  orderId: string,
  tenantId: string,
  sucursalId: string
): Promise<LoadOrderToChargeResult> {
  const [orderRes, itemsRes, invoices] = await Promise.all([
    supabase
      .from("digital_orders")
      .select("id, customer_name, numero_pedido, order_type, status, delivery_mode")
      .eq("id", orderId)
      .eq("tenant_id", tenantId)
      .eq("sucursal_id", sucursalId)
      .maybeSingle(),
    supabase
      .from("digital_order_items")
      .select("id, order_id, plato_id, name_snapshot, price_snapshot, quantity, subtotal, status, parent_item_id, notes, opciones")
      .eq("order_id", orderId)
      .eq("tenant_id", tenantId)
      .eq("status", "active"),
    fetchOrderInvoices(tenantId, [orderId]),
  ]);
  if (orderRes.error) throw orderRes.error;
  if (itemsRes.error) throw itemsRes.error;

  const order = orderRes.data as unknown as DigitalOrder | null;
  const items = (itemsRes.data ?? []) as unknown as DigitalOrderItem[];
  const invoiceNumber = invoices.get(orderId);
  if (invoiceNumber !== undefined) {
    return { ok: false, message: `Este pedido ya fue cobrado en la factura #${invoiceNumber}.` };
  }
  if (!order || !isChargeableOrder(order) || items.length === 0) {
    return { ok: false, message: "Este pedido ya no se puede cobrar. Revísalo en Pedidos." };
  }
  return {
    ok: true,
    order: {
      id: order.id,
      numero: order.numero_pedido,
      customerName: order.customer_name,
      isDelivery: isHomeDeliveryOrder(order),
      items,
    },
  };
}

/** "Pedido #12 (A domicilio)": printed on the invoice. */
export function orderChargeNote(order: Pick<OrderToCharge, "numero" | "isDelivery">): string {
  const number = order.numero === null ? "digital" : `#${order.numero}`;
  return `Pedido ${number} (${order.isDelivery ? "A domicilio" : "Para llevar"})`;
}

/**
 * Cart with the prices the customer accepted, delivery surcharge included.
 * One line per order line, never merged, so the total is exactly the one of the order.
 */
export function buildCartFromOrder<TPlato extends OrderCartPlato>(
  items: DigitalOrderItem[],
  platos: readonly TPlato[]
): PosCartLine<TPlato>[] {
  const byId = new Map(platos.map((plato) => [plato.id, plato]));
  const toLine = (item: DigitalOrderItem, prefix = ""): PosCartLine<TPlato> => {
    const known = item.plato_id === null ? undefined : byId.get(item.plato_id);
    const nota = item.notes?.trim();
    const unitPrice = Number(item.price_snapshot);
    return {
      lineId: item.id,
      plato: {
        ...(known ?? { disponible: true, categoria: "General", va_a_cocina: true }),
        id: item.plato_id,
        nombre: `${prefix}${item.name_snapshot}`,
        precio: unitPrice,
      } as TPlato,
      cantidad: item.quantity,
      opciones: parseOptionSnapshot(item.opciones),
      unitPrice,
      ...(nota ? { nota } : {}),
    };
  };
  return groupOrderItems(items).flatMap(({ mainItem, extras }) => [
    toLine(mainItem),
    ...extras.map((extra) => toLine(extra, "+ ")),
  ]);
}
