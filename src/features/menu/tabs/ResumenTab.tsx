import {
  ArrowRight,
  Calendar,
  Palette,
  QrCode,
  ShoppingBag,
  Truck,
  UtensilsCrossed,
} from "lucide-react";
import type { DigitalMenuTabId } from "../lib/digitalMenuTabs";
import type { WebDish } from "../lib/webDishes";

export interface ResumenTabProps {
  dishes: readonly WebDish[];
  digitalMenuEnabled: boolean;
  onSelectTab: (tabId: DigitalMenuTabId) => void;
  onOpenLocalMenu: () => void;
}

const QUICK_ACCESS_CARDS: ReadonlyArray<{
  tab: DigitalMenuTabId;
  title: string;
  desc: string;
  icon: typeof UtensilsCrossed;
}> = [
  {
    tab: "envio",
    title: "Envío",
    desc: "Sin cargo, por zona o con sus propios precios.",
    icon: Truck,
  },
  {
    tab: "platos",
    title: "Platos y precios",
    desc: "Qué platos se ofrecen en línea, con su foto y descripción.",
    icon: UtensilsCrossed,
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
  dishes,
  digitalMenuEnabled,
  onSelectTab,
  onOpenLocalMenu,
}: ResumenTabProps) {
  const stats = [
    { label: "Visibles", value: dishes.filter((dish) => dish.visible).length },
    { label: "Ocultos", value: dishes.filter((dish) => !dish.visible).length },
    { label: "Sin foto", value: dishes.filter((dish) => !dish.imageUrl).length },
    { label: "Agotados hoy", value: dishes.filter((dish) => dish.soldOutToday).length },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {stat.label}
            </div>
            <div className="mt-1 font-['Space_Grotesk'] text-2xl font-bold text-foreground tabular-nums">
              {stat.value}
            </div>
          </div>
        ))}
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
                digitalMenuEnabled
                  ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20"
                  : "bg-muted text-muted-foreground border-border"
              }`}
            >
              {digitalMenuEnabled ? "Sí" : "No"}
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

      <p className="text-xs text-muted-foreground">
        En la mesa tus clientes ven el menú del local. Con envío, lo que elijas en{" "}
        <button
          type="button"
          onClick={() => onSelectTab("envio")}
          className="text-xs text-primary font-semibold hover:underline cursor-pointer"
        >
          Envío
        </button>
        . Los platos nuevos se crean en{" "}
        <button
          type="button"
          onClick={onOpenLocalMenu}
          className="text-xs text-primary font-semibold hover:underline cursor-pointer"
        >
          Menú
        </button>
        .
      </p>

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
