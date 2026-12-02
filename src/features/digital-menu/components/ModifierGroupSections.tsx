import { effectiveMinSelect, type ModifierGroup } from "../../menu/lib/modifiers";
import type { GroupSelectionStatus } from "../../pos/lib/modifierPickerState";
import { MultiSelectGroup } from "./MultiSelectGroup";
import { SingleSelectGroup } from "./SingleSelectGroup";
import { publicMenuTheme } from "./public-app/publicMenuTheme";

export interface ModifierVariantStyles {
  sectionBorder: string;
  rowBorder: string;
  titleColor: string;
  mutedColor: string;
  requiredBadge: string;
  optionalBadge: string;
  controlBg: string;
  unselectedIndicator: string;
}

const VARIANT_STYLES: Record<"public" | "link", ModifierVariantStyles> = {
  public: {
    sectionBorder: "border-[#262626]",
    rowBorder: publicMenuTheme.divider,
    titleColor: "text-[#fafafa]",
    mutedColor: "text-[#adaaaa]",
    requiredBadge: "bg-[#ff906d] text-[#5b1600]",
    optionalBadge: "bg-[#262626] text-[#adaaaa]",
    controlBg: "bg-[#1a1a1a] border-[#3a3a3a]",
    unselectedIndicator: "border-[#3a3a3a] bg-transparent",
  },
  link: {
    sectionBorder: "border-white/10",
    rowBorder: "border-white/10",
    titleColor: "text-[#fff7ed]",
    mutedColor: "text-orange-100/70",
    requiredBadge: "bg-[#ff906d] text-[#24120b]",
    optionalBadge: "bg-white/10 text-orange-100/80",
    controlBg: "bg-white/10 border-white/15",
    unselectedIndicator: "border-white/30 bg-transparent",
  },
};

export interface ModifierGroupSectionsProps {
  groups: readonly ModifierGroup[];
  selections: Readonly<Record<string, number>>;
  groupStatuses: readonly GroupSelectionStatus[];
  currency: string;
  currencyFormatter: (value: number, currency: string) => string;
  onSelectSingle: (groupId: string, optionId: string) => void;
  onIncrementOption: (groupId: string, optionId: string) => void;
  onDecrementOption: (groupId: string, optionId: string) => void;
  variant?: "public" | "link";
}

function getGroupSubLabel(minRequired: number, maxAllowed: number): string {
  if (minRequired > 0) {
    return minRequired === maxAllowed
      ? `Elige ${minRequired}`
      : `Elige ${minRequired} a ${maxAllowed}`;
  }
  return `Hasta ${maxAllowed}`;
}

/**
 * Shared presentational modifier-group picker sections used by both
 * `DishDetailSheet` (public menu) and `DishExtrasModal` (link menu).
 */
export function ModifierGroupSections({
  groups,
  selections,
  groupStatuses,
  currency,
  currencyFormatter,
  onSelectSingle,
  onIncrementOption,
  onDecrementOption,
  variant = "public",
}: ModifierGroupSectionsProps) {
  if (groups.length === 0) return null;

  const statusByGroupId = new Map(groupStatuses.map((status) => [status.groupId, status]));
  const styles = VARIANT_STYLES[variant];

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const status = statusByGroupId.get(group.id);
        const minRequired = status?.minRequired ?? effectiveMinSelect(group);
        const maxAllowed = status?.maxAllowed ?? group.maxSelect;
        const isRequired = status?.required ?? minRequired > 0;
        const selectedCount = status?.selectedCount ?? 0;
        const isSingleSelect = group.maxSelect === 1;
        const subLabel = getGroupSubLabel(minRequired, maxAllowed);

        return (
          <section
            key={group.id}
            data-testid={`modifier-group-${group.id}`}
            className={`border-t ${styles.sectionBorder} pt-3.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className={`text-[15px] font-bold leading-snug ${styles.titleColor}`}>
                  {group.name}
                </h3>
                <p className={`text-xs ${styles.mutedColor}`}>{subLabel}</p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  isRequired ? styles.requiredBadge : styles.optionalBadge
                }`}
              >
                {isRequired ? "Obligatorio" : "Opcional"}
              </span>
            </div>

            {isSingleSelect ? (
              <SingleSelectGroup
                group={group}
                selections={selections}
                currency={currency}
                currencyFormatter={currencyFormatter}
                styles={styles}
                onSelectSingle={onSelectSingle}
              />
            ) : (
              <MultiSelectGroup
                group={group}
                selections={selections}
                selectedCount={selectedCount}
                currency={currency}
                currencyFormatter={currencyFormatter}
                styles={styles}
                onIncrementOption={onIncrementOption}
                onDecrementOption={onDecrementOption}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}
