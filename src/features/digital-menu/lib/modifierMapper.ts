import type {
  ModifierGroup,
  ModifierOption,
  OptionSnapshot,
} from "../../menu/lib/modifiers";

export interface RpcModifierOption {
  id: string;
  nombre: string;
  precio_extra: number;
  max_cantidad: number;
  disponible: boolean;
  sort_order: number;
}

export interface RpcModifierGroup {
  id: string;
  nombre: string;
  obligatorio: boolean;
  min_select: number;
  max_select: number;
  sort_order: number;
  options: RpcModifierOption[];
}

export interface OrderItemOptionArg {
  option_id: string;
  quantity: number;
}

function toBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
  }
  return fallback;
}

function toInt(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : fallback;
}

function toNonNegativeNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function parseOption(raw: unknown, groupId: string): ModifierOption | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  const name = typeof obj.nombre === "string" ? obj.nombre.trim() : "";
  if (!id || !name) return null;

  return {
    id,
    groupId,
    name,
    extraPrice: toNonNegativeNumber(obj.precio_extra, 0),
    maxQuantity: Math.max(1, toInt(obj.max_cantidad, 1)),
    available: toBool(obj.disponible, true),
    sortOrder: toInt(obj.sort_order, 0),
  };
}

/**
 * Normalizes `modifier_groups` from RPC payloads (snake_case Spanish columns)
 * into `ModifierGroup[]`.
 */
export function parseRpcModifierGroups(raw: unknown): ModifierGroup[] {
  if (!Array.isArray(raw)) return [];

  const groups: ModifierGroup[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id.trim() : "";
    const name = typeof obj.nombre === "string" ? obj.nombre.trim() : "";
    if (!id || !name) continue;

    const required = toBool(obj.obligatorio, false);
    const minSelect = Math.max(0, toInt(obj.min_select, required ? 1 : 0));
    const maxSelect = Math.max(Math.max(1, minSelect), toInt(obj.max_select, 1));
    const sortOrder = toInt(obj.sort_order, 0);

    const rawOptions = Array.isArray(obj.options) ? obj.options : [];
    const options: ModifierOption[] = [];
    for (const rawOpt of rawOptions) {
      const parsed = parseOption(rawOpt, id);
      if (parsed) options.push(parsed);
    }
    options.sort((a, b) => a.sortOrder - b.sortOrder);

    groups.push({
      id,
      name,
      required,
      minSelect,
      maxSelect,
      sortOrder,
      options,
    });
  }

  groups.sort((a, b) => a.sortOrder - b.sortOrder);
  return groups;
}

/**
 * Maps raw RPC menu items into items with parsed `modifier_groups`.
 */
export function withParsedModifierGroups<T extends { modifier_groups?: ModifierGroup[] }>(
  rawItems: unknown[],
): T[] {
  return rawItems.map((raw) => {
    const { modifier_groups: rawGroups, ...rest } = (
      typeof raw === "object" && raw !== null ? raw : {}
    ) as Record<string, unknown>;
    const groups = parseRpcModifierGroups(rawGroups);
    return {
      ...rest,
      ...(groups.length > 0 ? { modifier_groups: groups } : {}),
    } as T;
  });
}

/**
 * Converts client `OptionSnapshot[]` into the minimal RPC argument shape
 * `[{ option_id, quantity }]` (never sending prices).
 */
export function toOrderItemOptions(
  opciones: readonly OptionSnapshot[] | null | undefined,
): OrderItemOptionArg[] {
  if (!opciones || opciones.length === 0) return [];
  return opciones
    .filter((entry) => Boolean(entry.option_id) && entry.quantity > 0)
    .map((entry) => ({
      option_id: entry.option_id,
      quantity: entry.quantity,
    }));
}
