import {
  buildOptionSnapshot,
  effectiveMinSelect,
  unitPriceWithOptions,
  validateSelection,
  type ModifierGroup,
  type ModifierOption,
  type OptionSnapshot,
  type SelectedOption,
  type SelectionIssue,
} from "../../menu/lib/modifiers";

export interface ModifierPickerState {
  groups: ModifierGroup[];
  basePrice: number;
  /** Option ID -> selected quantity (> 0). */
  selections: Record<string, number>;
  lineQuantity: number;
  note: string;
}

export interface CreateModifierPickerStateInput {
  groups: ModifierGroup[];
  basePrice: number;
  initialOptions?: readonly OptionSnapshot[];
  initialQuantity?: number;
  initialNote?: string;
}

export interface GroupSelectionStatus {
  groupId: string;
  groupName: string;
  required: boolean;
  minRequired: number;
  maxAllowed: number;
  selectedCount: number;
  satisfied: boolean;
  missingCount: number;
  badgeText: string;
  badgeTone: "ready" | "required" | "optional";
}

export interface ModifierPickerDerived {
  selectedOptions: SelectedOption[];
  groupStatuses: GroupSelectionStatus[];
  issues: SelectionIssue[];
  isValid: boolean;
  missingGroupNames: string[];
  unitPrice: number;
  totalPrice: number;
  snapshot: OptionSnapshot[];
}

function sortGroupsAndOptions(groups: readonly ModifierGroup[]): ModifierGroup[] {
  return [...groups]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((group) => ({
      ...group,
      options: [...group.options].sort((a, b) => a.sortOrder - b.sortOrder),
    }));
}

function findGroupOption(
  groups: readonly ModifierGroup[],
  groupId: string,
  optionId: string,
): { group: ModifierGroup; option: ModifierOption } | null {
  const group = groups.find((g) => g.id === groupId);
  if (!group) return null;
  const option = group.options.find((o) => o.id === optionId);
  if (!option) return null;
  return { group, option };
}

function getGroupSelectedCount(
  group: ModifierGroup,
  selections: Readonly<Record<string, number>>,
): number {
  let count = 0;
  for (const option of group.options) {
    count += selections[option.id] ?? 0;
  }
  return count;
}

function roundToCents(amount: number): number {
  return Math.round((Number.isFinite(amount) ? amount : 0) * 100);
}

/**
 * Builds the initial state for the POS modifier picker dialog (add or edit mode).
 */
export function createModifierPickerState(
  input: CreateModifierPickerStateInput,
): ModifierPickerState {
  const groups = sortGroupsAndOptions(input.groups);
  const selections: Record<string, number> = {};

  if (input.initialOptions && input.initialOptions.length > 0) {
    const optionMap = new Map<string, { group: ModifierGroup; option: ModifierOption }>();
    for (const group of groups) {
      for (const option of group.options) {
        optionMap.set(option.id, { group, option });
      }
    }

    const groupTotals = new Map<string, number>();
    for (const entry of input.initialOptions) {
      const match = optionMap.get(entry.option_id);
      if (!match || !match.option.available) continue;
      if (!Number.isInteger(entry.quantity) || entry.quantity <= 0) continue;

      const currentGroupTotal = groupTotals.get(match.group.id) ?? 0;
      const groupRemaining = Math.max(0, match.group.maxSelect - currentGroupTotal);
      if (groupRemaining <= 0) continue;

      const existingOptQty = selections[entry.option_id] ?? 0;
      const optRemaining = Math.max(0, match.option.maxQuantity - existingOptQty);
      const clampedAdd = Math.min(entry.quantity, groupRemaining, optRemaining);
      if (clampedAdd <= 0) continue;

      selections[entry.option_id] = existingOptQty + clampedAdd;
      groupTotals.set(match.group.id, currentGroupTotal + clampedAdd);
    }
  }

  return {
    groups,
    basePrice: Number.isFinite(input.basePrice) ? input.basePrice : 0,
    selections,
    lineQuantity: Math.max(1, Math.floor(input.initialQuantity ?? 1)),
    note: input.initialNote ?? "",
  };
}

/**
 * Selects an option in a single-select group (`maxSelect === 1`), replacing any
 * previous selection in that group. Deselects when tapping an already-selected
 * option in an optional group (`effectiveMinSelect === 0`).
 */
export function selectSingleOption(
  state: ModifierPickerState,
  groupId: string,
  optionId: string,
): ModifierPickerState {
  const match = findGroupOption(state.groups, groupId, optionId);
  if (!match || !match.option.available) return state;

  const wasSelected = (state.selections[optionId] ?? 0) > 0;
  const minRequired = effectiveMinSelect(match.group);
  const nextSelections = { ...state.selections };

  for (const opt of match.group.options) {
    delete nextSelections[opt.id];
  }

  if (!(wasSelected && minRequired === 0)) {
    nextSelections[optionId] = 1;
  }

  return { ...state, selections: nextSelections };
}

/**
 * Increments a multi-select option quantity up to `option.maxQuantity` and `group.maxSelect`.
 */
export function incrementModifierOption(
  state: ModifierPickerState,
  groupId: string,
  optionId: string,
): ModifierPickerState {
  const match = findGroupOption(state.groups, groupId, optionId);
  if (!match || !match.option.available) return state;

  if (match.group.maxSelect === 1) {
    return selectSingleOption(state, groupId, optionId);
  }

  const currentQty = state.selections[optionId] ?? 0;
  const groupCount = getGroupSelectedCount(match.group, state.selections);

  if (currentQty >= match.option.maxQuantity) return state;
  if (groupCount >= match.group.maxSelect) return state;

  return {
    ...state,
    selections: {
      ...state.selections,
      [optionId]: currentQty + 1,
    },
  };
}

/**
 * Decrements a multi-select option quantity down to 0 (removing the entry).
 */
export function decrementModifierOption(
  state: ModifierPickerState,
  groupId: string,
  optionId: string,
): ModifierPickerState {
  const match = findGroupOption(state.groups, groupId, optionId);
  if (!match) return state;

  const currentQty = state.selections[optionId] ?? 0;
  if (currentQty <= 0) return state;

  const nextSelections = { ...state.selections };
  if (currentQty === 1) {
    delete nextSelections[optionId];
  } else {
    nextSelections[optionId] = currentQty - 1;
  }

  return { ...state, selections: nextSelections };
}

export function setPickerLineQuantity(
  state: ModifierPickerState,
  quantity: number,
): ModifierPickerState {
  const safe = Number.isFinite(quantity) ? Math.max(1, Math.floor(quantity)) : 1;
  return { ...state, lineQuantity: safe };
}

export function setPickerNote(
  state: ModifierPickerState,
  note: string,
): ModifierPickerState {
  return { ...state, note };
}

function buildGroupBadgeText(
  group: ModifierGroup,
  minRequired: number,
  selectedCount: number,
  satisfied: boolean,
): { badgeText: string; badgeTone: "ready" | "required" | "optional" } {
  if (minRequired > 0) {
    if (satisfied) {
      return { badgeText: "✓ Listo", badgeTone: "ready" };
    }
    const countLabel =
      minRequired === group.maxSelect
        ? `elige ${minRequired}`
        : `${minRequired}–${group.maxSelect}`;
    return { badgeText: `Obligatorio · ${countLabel}`, badgeTone: "required" };
  }

  if (selectedCount > 0 && satisfied) {
    return { badgeText: "✓ Listo", badgeTone: "ready" };
  }

  return { badgeText: `Opcional · hasta ${group.maxSelect}`, badgeTone: "optional" };
}

/**
 * Derives validation issues, per-group satisfaction badges, live unit/total prices,
 * and the immutable `OptionSnapshot[]` from `modifiers.ts`.
 */
export function deriveModifierPickerState(
  state: ModifierPickerState,
): ModifierPickerDerived {
  const selectedOptions: SelectedOption[] = [];
  const previewSnapshot: OptionSnapshot[] = [];

  for (const group of state.groups) {
    for (const option of group.options) {
      const qty = state.selections[option.id] ?? 0;
      if (qty > 0) {
        selectedOptions.push({ optionId: option.id, quantity: qty });
        previewSnapshot.push({
          group_id: group.id,
          group_name: group.name,
          option_id: option.id,
          option_name: option.name,
          extra_price: roundToCents(option.extraPrice) / 100,
          quantity: qty,
        });
      }
    }
  }

  const groupStatuses: GroupSelectionStatus[] = state.groups.map((group) => {
    const selectedCount = getGroupSelectedCount(group, state.selections);
    const minRequired = effectiveMinSelect(group);
    const maxAllowed = group.maxSelect;
    const satisfied = selectedCount >= minRequired && selectedCount <= maxAllowed;
    const missingCount = Math.max(0, minRequired - selectedCount);
    const { badgeText, badgeTone } = buildGroupBadgeText(
      group,
      minRequired,
      selectedCount,
      satisfied,
    );

    return {
      groupId: group.id,
      groupName: group.name,
      required: group.required || minRequired > 0,
      minRequired,
      maxAllowed,
      selectedCount,
      satisfied,
      missingCount,
      badgeText,
      badgeTone,
    };
  });

  const issues = validateSelection(state.groups, selectedOptions);
  const isValid = issues.length === 0;
  const missingGroupNames = groupStatuses
    .filter((status) => !status.satisfied && status.missingCount > 0)
    .map((status) => status.groupName);

  const snapshot = isValid ? buildOptionSnapshot(state.groups, selectedOptions) : previewSnapshot;
  const unitPrice = unitPriceWithOptions(state.basePrice, snapshot);
  const totalPrice = (roundToCents(unitPrice) * state.lineQuantity) / 100;

  return {
    selectedOptions,
    groupStatuses,
    issues,
    isValid,
    missingGroupNames,
    unitPrice,
    totalPrice,
    snapshot,
  };
}
