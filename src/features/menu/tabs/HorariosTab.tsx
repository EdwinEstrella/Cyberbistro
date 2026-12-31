import { useState } from "react";
import { ExternalLink, Layers } from "lucide-react";
import { toast } from "sonner";
import type { Menu } from "../../menu-links/lib/types";
import type { CreateCalendarMenuValues } from "../../digital-menu/hooks/usePublicMenuCalendar";
import { PublicMenuCalendarSection } from "../../digital-menu/components/public-menu/PublicMenuCalendarSection";

export interface HorariosTabProps {
  assignedMenu?: Menu | null;
  menus: Menu[];
  selectedCalendarMenuId: string;
  onSelectedCalendarMenuIdChange: (id: string) => void;
  updatingCalendar: boolean;
  creatingMenu: boolean;
  hasSettingsId: boolean;
  onAssignCalendar: () => void;
  onRemoveCalendar: () => void;
  onEditCalendar: (menuId: string) => void;
  onCreateAndAssignMenu: (values: CreateCalendarMenuValues) => Promise<string | null>;
  onNavigateToMenuEditor: (menuId: string) => void;
}

export function HorariosTab({
  assignedMenu,
  menus,
  selectedCalendarMenuId,
  onSelectedCalendarMenuIdChange,
  updatingCalendar,
  creatingMenu,
  hasSettingsId,
  onAssignCalendar,
  onRemoveCalendar,
  onEditCalendar,
  onCreateAndAssignMenu,
  onNavigateToMenuEditor,
}: HorariosTabProps) {
  const [showCreateMenu, setShowCreateMenu] = useState(false);

  const handleOpenCreateMenu = () => {
    if (!hasSettingsId) {
      toast.error(
        "Guarda primero la configuración del menú público antes de asignar un calendario."
      );
      return;
    }
    setShowCreateMenu(true);
  };

  const handleCreateAndAssign = async (values: CreateCalendarMenuValues) => {
    const menuId = await onCreateAndAssignMenu(values);
    if (menuId) {
      setShowCreateMenu(false);
      onEditCalendar(menuId);
    }
  };

  return (
    <div className="space-y-6">
      <PublicMenuCalendarSection
        assignedMenu={assignedMenu}
        menus={menus}
        selectedCalendarMenuId={selectedCalendarMenuId}
        onSelectedCalendarMenuIdChange={onSelectedCalendarMenuIdChange}
        updatingCalendar={updatingCalendar}
        hasSettingsId={hasSettingsId}
        onAssignCalendar={onAssignCalendar}
        onRemoveCalendar={onRemoveCalendar}
        onEditCalendar={onEditCalendar}
        showCreateMenu={showCreateMenu}
        onOpenCreateMenu={handleOpenCreateMenu}
        onCloseCreateMenu={() => setShowCreateMenu(false)}
        creatingMenu={creatingMenu}
        onCreateAndAssignMenu={handleCreateAndAssign}
      />

      {menus.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="size-4 text-primary" />
            <h3 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
              Menús guardados
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {menus.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onNavigateToMenuEditor(m.id)}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 hover:bg-muted/60 px-3.5 py-2.5 text-left cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-foreground truncate">{m.name}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {m.schedule_mode === "weekly" ? "Semanal" : "Recurrente"}
                  </div>
                </div>
                <ExternalLink className="size-3.5 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
