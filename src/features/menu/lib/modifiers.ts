export interface ModifierOption {
  id: string;
  groupId: string;
  name: string;
  extraPrice: number;
  maxQuantity: number;
  available: boolean;
  sortOrder: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  options: ModifierOption[];
}

export interface SelectedOption {
  optionId: string;
  quantity: number;
}

export interface OptionSnapshot {
  group_id: string;
  group_name: string;
  option_id: string;
  option_name: string;
  extra_price: number;
  quantity: number;
}

export type SelectionIssueCode =
  | "below_min"
  | "above_max"
  | "unknown_option"
  | "unavailable_option"
  | "option_quantity_exceeded"
  | "invalid_quantity";

export interface SelectionIssue {
  groupId: string | null;
  optionId?: string;
  code: SelectionIssueCode;
}

interface IndexedOption {
  group: ModifierGroup;
  option: ModifierOption;
}

function indexOptions(groups: readonly ModifierGroup[]): Map<string, IndexedOption> {
  const index = new Map<string, IndexedOption>();
  for (const group of groups) {
    for (const option of group.options) {
      index.set(option.id, { group, option });
    }
  }
  return index;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function roundToCents(amount: number): number {
  return Math.round(amount * 100);
}

/**
 * Returns the effective minimum selection count for a modifier group.
 * Required groups always require at least 1 selection even if minSelect is 0.
 */
export function effectiveMinSelect(group: ModifierGroup): number {
  const baseMin = Math.max(0, Math.floor(group.minSelect));
  return group.required ? Math.max(1, baseMin) : baseMin;
}

/**
 * Validates selected options against modifier group rules and option availability.
 * Returns an empty array when the selection is valid.
 */
export function validateSelection(
  groups: ModifierGroup[],
  selected: SelectedOption[],
): SelectionIssue[] {
  const issues: SelectionIssue[] = [];
  const optionIndex = indexOptions(groups);
  const mergedQuantities = new Map<string, number>();
  const unavailableReported = new Set<string>();

  for (const entry of selected) {
    const match = optionIndex.get(entry.optionId);
    const validQty = isPositiveInteger(entry.quantity);

    if (!match) {
      issues.push({
        groupId: null,
        optionId: entry.optionId,
        code: "unknown_option",
      });
      if (!validQty) {
        issues.push({
          groupId: null,
          optionId: entry.optionId,
          code: "invalid_quantity",
        });
      }
      continue;
    }

    if (!validQty) {
      issues.push({
        groupId: match.group.id,
        optionId: entry.optionId,
        code: "invalid_quantity",
      });
      continue;
    }

    if (!match.option.available && !unavailableReported.has(entry.optionId)) {
      unavailableReported.add(entry.optionId);
      issues.push({
        groupId: match.group.id,
        optionId: entry.optionId,
        code: "unavailable_option",
      });
    }

    mergedQuantities.set(
      entry.optionId,
      (mergedQuantities.get(entry.optionId) ?? 0) + entry.quantity,
    );
  }

  const groupTotals = new Map<string, number>();

  for (const [optionId, totalQty] of mergedQuantities.entries()) {
    const match = optionIndex.get(optionId);
    if (!match) continue;

    if (totalQty > match.option.maxQuantity) {
      issues.push({
        groupId: match.group.id,
        optionId,
        code: "option_quantity_exceeded",
      });
    }

    groupTotals.set(
      match.group.id,
      (groupTotals.get(match.group.id) ?? 0) + totalQty,
    );
  }

  for (const group of groups) {
    const count = groupTotals.get(group.id) ?? 0;
    const minSelect = effectiveMinSelect(group);
    if (count < minSelect) {
      issues.push({ groupId: group.id, code: "below_min" });
    }
    if (count > group.maxSelect) {
      issues.push({ groupId: group.id, code: "above_max" });
    }
  }

  return issues;
}

/**
 * Builds an immutable, deterministically ordered option snapshot after validating
 * the selection. Merges duplicate optionIds by summing their quantities.
 */
export function buildOptionSnapshot(
  groups: ModifierGroup[],
  selected: SelectedOption[],
): OptionSnapshot[] {
  const issues = validateSelection(groups, selected);
  if (issues.length > 0) {
    const summary = issues
      .map((issue) => `${issue.code}(${issue.groupId ?? "unknown"}:${issue.optionId ?? "*"})`)
      .join(", ");
    throw new Error(`Invalid modifier selection: ${summary}`);
  }

  const mergedQuantities = new Map<string, number>();
  for (const entry of selected) {
    mergedQuantities.set(
      entry.optionId,
      (mergedQuantities.get(entry.optionId) ?? 0) + entry.quantity,
    );
  }

  const orderedGroups = [...groups].sort((a, b) => a.sortOrder - b.sortOrder);
  const snapshots: OptionSnapshot[] = [];

  for (const group of orderedGroups) {
    const orderedOptions = [...group.options].sort((a, b) => a.sortOrder - b.sortOrder);
    for (const option of orderedOptions) {
      const quantity = mergedQuantities.get(option.id);
      if (!quantity) continue;
      snapshots.push({
        group_id: group.id,
        group_name: group.name,
        option_id: option.id,
        option_name: option.name,
        extra_price: roundToCents(option.extraPrice) / 100,
        quantity,
      });
    }
  }

  return snapshots;
}

export interface DishPriceRange {
  min: number;
  max: number;
}

/**
 * Computes the minimum and maximum customer unit price for a dish given its base
 * price and linked modifier groups, using integer-cent arithmetic.
 */
export function priceRangeForDish(
  basePrice: number,
  groups: readonly ModifierGroup[],
): DishPriceRange {
  const safeBaseCents = Math.max(0, roundToCents(Number.isFinite(basePrice) ? basePrice : 0));
  let minExtraCents = 0;
  let maxExtraCents = 0;

  for (const group of groups) {
    const availableOptions = group.options.filter((opt) => opt.available);
    if (availableOptions.length === 0) continue;

    const minRequired = effectiveMinSelect(group);
    const maxAllowed = Math.max(minRequired, Math.max(0, Math.floor(group.maxSelect)));

    if (minRequired > 0) {
      const sortedAsc = [...availableOptions].sort(
        (a, b) => roundToCents(a.extraPrice) - roundToCents(b.extraPrice),
      );
      let remaining = minRequired;
      for (const opt of sortedAsc) {
        if (remaining <= 0) break;
        const optMax = Math.max(1, Math.floor(opt.maxQuantity));
        const take = Math.min(remaining, optMax);
        minExtraCents += roundToCents(opt.extraPrice) * take;
        remaining -= take;
      }
    }

    if (maxAllowed > 0) {
      const sortedDesc = [...availableOptions].sort(
        (a, b) => roundToCents(b.extraPrice) - roundToCents(a.extraPrice),
      );
      let remaining = maxAllowed;
      let taken = 0;
      for (const opt of sortedDesc) {
        if (remaining <= 0) break;
        const cents = roundToCents(opt.extraPrice);
        if (cents < 0 && taken >= minRequired) break;
        const optMax = Math.max(1, Math.floor(opt.maxQuantity));
        const take = Math.min(remaining, optMax);
        maxExtraCents += cents * take;
        remaining -= take;
        taken += take;
      }
    }
  }

  return {
    min: (safeBaseCents + minExtraCents) / 100,
    max: (safeBaseCents + maxExtraCents) / 100,
  };
}

/**
 * Computes final unit price = basePrice + sum(extra_price * quantity) using
 * integer-cent arithmetic to prevent floating-point drift.
 */
export function unitPriceWithOptions(
  basePrice: number,
  snapshot: readonly OptionSnapshot[],
): number {
  let totalCents = roundToCents(basePrice);
  for (const item of snapshot) {
    totalCents += roundToCents(item.extra_price) * item.quantity;
  }
  return totalCents / 100;
}

/**
 * Produces a stable, order-independent fingerprint for a snapshot:
 * sorted "optionId:qty" entries joined by "|", or "" when empty.
 */
export function optionsFingerprint(
  snapshot: readonly OptionSnapshot[] | null | undefined,
): string {
  if (!snapshot || snapshot.length === 0) return "";

  const counts = new Map<string, number>();
  for (const item of snapshot) {
    counts.set(item.option_id, (counts.get(item.option_id) ?? 0) + item.quantity);
  }

  return [...counts.entries()]
    .sort(([idA], [idB]) => (idA < idB ? -1 : idA > idB ? 1 : 0))
    .map(([optionId, qty]) => `${optionId}:${qty}`)
    .join("|");
}

/**
 * Formats chosen options into a human-readable summary such as
 * "Pollo horneado, 2x Tostones", or "" when none are selected.
 */
export function formatOptionsSummary(
  snapshot: readonly OptionSnapshot[] | null | undefined,
): string {
  if (!snapshot || snapshot.length === 0) return "";

  return snapshot
    .map((item) => (item.quantity > 1 ? `${item.quantity}x ${item.option_name}` : item.option_name))
    .join(", ");
}

/**
 * Trims text and truncates with a trailing "…" if longer than maxLength.
 */
export function truncateText(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (maxLength <= 0) return "";
  if (trimmed.length <= maxLength) return trimmed;
  if (maxLength === 1) return "…";
  return `${trimmed.slice(0, maxLength - 1)}…`;
}

/**
 * Tolerantly parses an opciones value from DB jsonb or JSON string, dropping
 * any malformed entries and returning [] on null or invalid input.
 */
export function parseOptionSnapshot(value: unknown): OptionSnapshot[] {
  let raw: unknown = value;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(raw)) return [];

  const parsed: OptionSnapshot[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      continue;
    }
    const candidate = entry as Record<string, unknown>;
    if (
      !isNonEmptyString(candidate.group_id) ||
      !isNonEmptyString(candidate.group_name) ||
      !isNonEmptyString(candidate.option_id) ||
      !isNonEmptyString(candidate.option_name) ||
      typeof candidate.extra_price !== "number" ||
      !Number.isFinite(candidate.extra_price) ||
      candidate.extra_price < 0 ||
      !isPositiveInteger(candidate.quantity)
    ) {
      continue;
    }

    parsed.push({
      group_id: candidate.group_id,
      group_name: candidate.group_name,
      option_id: candidate.option_id,
      option_name: candidate.option_name,
      extra_price: roundToCents(candidate.extra_price) / 100,
      quantity: candidate.quantity,
    });
  }

  return parsed;
}
