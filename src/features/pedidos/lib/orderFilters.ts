import type { DigitalOrder } from "./pedidosTypes";

export type OrderFilter = "pending" | "accepted";

export const ORDER_FILTERS: readonly { id: OrderFilter; label: string; empty: string }[] = [
  { id: "pending", label: "Por responder", empty: "No hay pedidos esperando respuesta." },
  { id: "accepted", label: "Aceptados", empty: "Todavía no hay pedidos aceptados." },
];

const STATUS_LABELS: Record<string, string> = {
  pending: "Por responder",
  accepted: "Aceptado",
  rejected: "Cancelado",
};

export function orderStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function countByStatus(orders: readonly Pick<DigitalOrder, "status">[], filter: OrderFilter): number {
  return orders.filter((order) => order.status === filter).length;
}
