import type { DigitalOrder, DigitalOrderItem, MenuLinkJoined } from './pedidosTypes';
import {
  formatOptionsSummary,
  parseOptionSnapshot,
  type OptionSnapshot,
} from '../../menu/lib/modifiers';

export interface GroupedOrderItem {
  mainItem: DigitalOrderItem;
  extras: DigitalOrderItem[];
}

export function extractOrderLinkInfo(order: DigitalOrder): {
  isCompanyOrder: boolean;
  companyName: string | null;
  linkLabel: string | null;
  employeeName: string | null;
  customerId: string | null;
  creditLimit: number | null;
} {
  const isCompanyOrder = order.order_type === 'company';
  const rawLink = order.menu_links;
  const link: MenuLinkJoined | null = Array.isArray(rawLink)
    ? (rawLink[0] ?? null)
    : (rawLink ?? null);

  const rawCustomer = link?.customer;
  const customer = Array.isArray(rawCustomer)
    ? (rawCustomer[0] ?? null)
    : (rawCustomer ?? null);

  const companyName = customer?.name?.trim() || null;
  const linkLabel = link?.label?.trim() || null;
  const employeeName = order.employee_name?.trim() || null;
  const customerId = customer?.id || link?.customer_id || null;
  const creditLimit = customer?.credit_limit !== undefined && customer?.credit_limit !== null ? Number(customer.credit_limit) : null;

  return {
    isCompanyOrder,
    companyName,
    linkLabel,
    employeeName,
    customerId,
    creditLimit,
  };
}

export function groupOrderItems(items: DigitalOrderItem[]): GroupedOrderItem[] {
  const mainItems: DigitalOrderItem[] = [];
  const extrasByParentId = new Map<string, DigitalOrderItem[]>();
  const allMainIds = new Set<string>();

  for (const item of items) {
    if (!item.parent_item_id) {
      mainItems.push(item);
      allMainIds.add(item.id);
    } else {
      const list = extrasByParentId.get(item.parent_item_id) ?? [];
      list.push(item);
      extrasByParentId.set(item.parent_item_id, list);
    }
  }

  const grouped: GroupedOrderItem[] = mainItems.map((mainItem) => ({
    mainItem,
    extras: extrasByParentId.get(mainItem.id) ?? [],
  }));

  // Handle any orphaned extras (e.g. if parent dish was deleted/missing)
  for (const [parentId, orphanList] of extrasByParentId.entries()) {
    if (!allMainIds.has(parentId)) {
      for (const orphan of orphanList) {
        grouped.push({
          mainItem: orphan,
          extras: [],
        });
      }
    }
  }

  return grouped;
}

export function computeActiveTotal(items: DigitalOrderItem[]): number {
  return items.reduce((sum, item) => {
    if (item.status === 'active') {
      return sum + (Number(item.subtotal) || 0);
    }
    return sum;
  }, 0);
}

export function getActiveItems(items: DigitalOrderItem[]): DigitalOrderItem[] {
  return items.filter((item) => item.status === 'active');
}

export function formatCurrencyDOP(value: number): string {
  return new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP' }).format(value || 0);
}

export function formatExtraDisplay(extra: DigitalOrderItem): string {
  return `+ ${extra.name_snapshot} ×${extra.quantity}  ${formatCurrencyDOP(extra.subtotal)}`;
}

export function formatOrderItemOptionsSummary(item: Pick<DigitalOrderItem, 'opciones'>): string {
  const opciones = parseOptionSnapshot(item.opciones);
  return formatOptionsSummary(opciones);
}

export interface DigitalOrderConsumoInsert {
  tenant_id: string | null;
  sucursal_id: string;
  comanda_id: string | null;
  mesa_numero: number | null;
  plato_id: number | null;
  nombre: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  tipo: 'cocina' | 'directo';
  estado: 'enviado_cocina' | 'entregado';
  created_by_auth_user_id: null;
  opciones: OptionSnapshot[] | null;
}

export function buildConsumosFromOrderItems(
  activeLines: DigitalOrderItem[],
  ctx: {
    tenantId: string | null;
    sucursalId: string;
    comandaId: string | null;
    mesaNumero: number | null;
    kitchenEnabled: boolean;
  }
): DigitalOrderConsumoInsert[] {
  return activeLines.map((line) => {
    const opciones = parseOptionSnapshot(line.opciones);
    return {
      tenant_id: ctx.tenantId,
      sucursal_id: ctx.sucursalId,
      comanda_id: ctx.comandaId,
      mesa_numero: ctx.mesaNumero,
      plato_id: line.plato_id ?? null,
      nombre: line.name_snapshot,
      cantidad: line.quantity,
      precio_unitario: line.price_snapshot,
      subtotal: line.subtotal,
      tipo: ctx.kitchenEnabled ? 'cocina' : 'directo',
      estado: ctx.kitchenEnabled ? 'enviado_cocina' : 'entregado',
      created_by_auth_user_id: null,
      opciones: opciones.length > 0 ? opciones : null,
    };
  });
}
