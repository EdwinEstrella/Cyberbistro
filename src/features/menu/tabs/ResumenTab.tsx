import {
  ArrowRight,
  Calendar,
  Palette,
  QrCode,
  ShoppingBag,
  Sliders,
  UtensilsCrossed,
} from "lucide-react";
import type { MenuWorkspaceTabId } from "../MenuWorkspacePage";

export interface ResumenTabProps {
  activeDishCount: number;
  soldOutDishCount: number;
  categoryCount: number;
  modifierGroupCount: number;
  canUseDigitalMenu: boolean;
  digitalMenuEnabled: boolean;
  onSelectTab: (tabId: MenuWorkspaceTabId) => void;
}

const QUICK_ACCESS_CARDS: ReadonlyArray<{
  tab: MenuWorkspaceTabId;
  title: string;
  desc: string;
  icon: typeof UtensilsCrossed;
}> = [
  {
    tab: "menu",
    title: "Catálogo de platos",
    desc: "Crea y organiza platos, precios y categorías.",
    icon: UtensilsCrossed,
  },
  {
    tab: "opciones",
    title: "Opciones y adicionales",
    desc: "Grupos reutilizables de modificadores.",
    icon: Sliders,
  },
  {
    tab: "horarios",
    title: "Horarios y calendarios",
    desc: "Asigna menús por día de la semana.",
    icon: Calendar,
  },
  {
    tab: "apariencia",
    title: "Apariencia",
    desc: "Logo, banner, enlace y contacto público.",
    icon: Palette,
  },
  {
    tab: "enlace",
    title: "Enlace y QR",
    desc: "QR general, QR por mesa y links de empresa.",
    icon: QrCode,
  },
  {
    tab: "pedidos",
    title: "Pedidos online",
    desc: "Estado de pedidos web y acceso a cola entrante.",
    icon: ShoppingBag,
  },
];

export function ResumenTab({
  activeDishCount,
  soldOutDishCount,
  categoryCount,
  modifierGroupCount,
  canUseDigitalMenu,
  digitalMenuEnabled,
  onSelectTab,
}: ResumenTabProps) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Platos activos
          </div>
          <div className="mt-1 font-['Space_Grotesk'] text-2xl font-bold text-foreground tabular-nums">
            {activeDishCount}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Agotados
          </div>
          <div className="mt-1 font-['Space_Grotesk'] text-2xl font-bold text-foreground tabular-nums">
            {soldOutDishCount}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Categorías
          </div>
          <div className="mt-1 font-['Space_Grotesk'] text-2xl font-bold text-foreground tabular-nums">
            {categoryCount}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Grupos de opciones
          </div>
          <div className="mt-1 font-['Space_Grotesk'] text-2xl font-bold text-foreground tabular-nums">
            {modifierGroupCount}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Estado del menú público
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span className="font-['Space_Grotesk'] text-lg font-bold text-foreground">
              Menú público activo:
            </span>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                canUseDigitalMenu && digitalMenuEnabled
                  ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20"
                  : "bg-muted text-muted-foreground border-border"
              }`}
            >
              {canUseDigitalMenu
                ? digitalMenuEnabled
                  ? "Sí"
                  : "No"
                : "No (Plan Profesional+)"}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onSelectTab("apariencia")}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/60 hover:bg-muted px-3.5 py-2 text-xs font-semibold text-foreground cursor-pointer transition-colors"
        >
          <span>Configurar apariencia</span>
          <ArrowRight className="size-3.5" />
        </button>
      </div>

      <div className="space-y-3">
        <h2 className="font-['Space_Grotesk'] text-sm font-bold text-foreground uppercase tracking-wider">
          Accesos rápidos
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {QUICK_ACCESS_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.tab}
                type="button"
                onClick={() => onSelectTab(card.tab)}
                className="text-left rounded-2xl border border-border bg-card p-4 hover:border-primary/40 hover:bg-muted/30 transition-all cursor-pointer flex items-start gap-3 shadow-sm"
              >
                <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
                  <Icon className="size-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
                    {card.title}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">{card.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
