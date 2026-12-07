import { effectiveMinSelect, type ModifierGroup } from "../../menu/lib/modifiers";
import type { GroupSelectionStatus } from "../../pos/lib/modifierPickerState";

function indexStatuses(
  statuses: readonly GroupSelectionStatus[],
): Map<string, GroupSelectionStatus> {
  return new Map(statuses.map((status) => [status.groupId, status]));
}

function getGroupState(
  group: ModifierGroup,
  statusById: ReadonlyMap<string, GroupSelectionStatus>,
): { required: boolean; satisfied: boolean; selectedCount: number } {
  const status = statusById.get(group.id);
  if (status) return status;
  return {
    required: group.required || effectiveMinSelect(group) > 0,
    satisfied: false,
    selectedCount: 0,
  };
}

/**
 * Returns the group ID that should start expanded: the first required group
 * that is not yet satisfied, or the first group when none are unmet.
 */
export function initialOpenGroupId(
  groups: readonly ModifierGroup[],
  statuses: readonly GroupSelectionStatus[],
): string | null {
  if (groups.length === 0) return null;

  const statusById = indexStatuses(statuses);
  const firstUnmetRequired = groups.find((group) => {
    const state = getGroupState(group, statusById);
    return state.required && !state.satisfied;
  });

  return firstUnmetRequired ? firstUnmetRequired.id : groups[0].id;
}

/**
 * Computes the next group ID to open after picking an option in `pickedGroupId`.
 * Advances to the next group in order with no selection yet, or wraps around to
 * the first earlier required group that still lacks a selection, or returns null.
 */
export function nextOpenGroupIdAfterPick(
  groups: readonly ModifierGroup[],
  statuses: readonly GroupSelectionStatus[],
  pickedGroupId: string,
): string | null {
  if (groups.length === 0) return null;

  const statusById = indexStatuses(statuses);
  const pickedIdx = groups.findIndex((group) => group.id === pickedGroupId);

  for (let i = pickedIdx + 1; i < groups.length; i += 1) {
    if (getGroupState(groups[i], statusById).selectedCount === 0) {
      return groups[i].id;
    }
  }

  for (let i = 0; i < pickedIdx; i += 1) {
    const state = getGroupState(groups[i], statusById);
    if (state.required && state.selectedCount === 0) {
      return groups[i].id;
    }
  }

  return null;
}

/**
 * Toggles a group header: collapses if already open, otherwise opens it.
 */
export function toggleOpenGroupId(
  current: string | null,
  tappedId: string,
): string | null {
  return current === tappedId ? null : tappedId;
}

/**
 * Formats a one-line summary of the selected options in a modifier group,
 * or returns null when nothing is selected.
 */
export function summarizeGroupSelection(
  group: ModifierGroup,
  selections: Readonly<Record<string, number>>,
  currency: string,
  currencyFormatter: (value: number, currency: string) => string,
): string | null {
  const parts: string[] = [];

  for (const option of group.options) {
    const qty = selections[option.id] ?? 0;
    if (qty <= 0) continue;

    const label = qty > 1 ? `${option.name} ×${qty}` : option.name;
    const extraTotal = option.extraPrice * qty;
    if (extraTotal > 0) {
      parts.push(`${label} · + ${currencyFormatter(extraTotal, currency)}`);
    } else {
      parts.push(label);
    }
  }

  return parts.length > 0 ? parts.join(", ") : null;
}
