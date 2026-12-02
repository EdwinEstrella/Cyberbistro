import { ShoppingBag } from "lucide-react";

export interface PedidosTabProps {
  enabled: boolean;
  slug: string;
  whatsapp: string;
  onGoToPedidos: () => void;
  onOpenApariencia: () => void;
}

export function PedidosTab({
  enabled,
  slug,
  whatsapp,
  onGoToPedidos,
  onOpenApariencia,
}: PedidosTabProps) {
  return (
    <div className="max-w-2xl space-y-4">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-['Space_Grotesk'] text-base font-bold text-foreground">
              Pedidos online y entrega a domicilio
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Cuando el menú digital está activo, los clientes pueden enviar pedidos para recoger, en mesa o a domicilio con ubicación.
            </p>
          </div>
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border shrink-0 ${
              enabled
                ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20"
                : "bg-muted text-muted-foreground border-border"
            }`}
          >
            {enabled ? "Activo" : "Inactivo"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-border bg-muted/20 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Enlace público
            </div>
            <div className="mt-1 font-mono text-foreground truncate">
              {slug ? `#/menu/${slug}` : "Sin configurar"}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-muted/20 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              WhatsApp de contacto
            </div>
            <div className="mt-1 text-foreground truncate">
              {whatsapp || "No configurado"}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border">
          <button
            type="button"
            onClick={onGoToPedidos}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90 cursor-pointer shadow-sm"
          >
            <ShoppingBag className="size-3.5" />
            <span>Ir a Pedidos entrantes</span>
          </button>
          <button
            type="button"
            onClick={onOpenApariencia}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/60 hover:bg-muted px-4 py-2 text-xs font-semibold text-foreground cursor-pointer transition-colors"
          >
            <span>Editar activación y WhatsApp</span>
          </button>
        </div>
      </div>
    </div>
  );
}
