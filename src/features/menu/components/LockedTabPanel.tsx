const PLAN_UPGRADE_WHATSAPP_URL =
  "https://wa.me/18095968986?text=quiero%20subir%20de%20plan%20por%20favor";

export interface LockedTabPanelProps {
  title?: string;
  subtitle?: string;
  description?: string;
  ctaLabel?: string;
}

export function LockedTabPanel({
  title = "Función Exclusiva",
  subtitle = "Plan Superior Requerido",
  description = "Para acceder a esta opción se necesita un plan mayor al actual. Mejorá tu cuenta para habilitar todas las herramientas de gestión avanzada.",
  ctaLabel = "Subir de Plan por WhatsApp",
}: LockedTabPanelProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-8 sm:p-12 flex flex-col items-center justify-center text-center shadow-sm relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(255,144,109,0.06),transparent)] pointer-events-none" />
      <div className="bg-[rgba(255,144,109,0.12)] border border-[rgba(255,144,109,0.3)] rounded-full size-16 flex items-center justify-center shadow-[0_0_20px_rgba(255,144,109,0.15)] mb-4">
        <svg
          className="size-7 text-[#ff906d]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 4l3 12h14l3-12-6 7-4-7-4 7-6-7z" />
          <path d="M3 20h18" />
        </svg>
      </div>
      <div className="flex flex-col gap-1 mb-3">
        <h3 className="font-['Space_Grotesk'] font-bold text-foreground text-lg uppercase tracking-wider">
          {title}
        </h3>
        <span className="font-['Space_Grotesk'] font-bold text-[#ff906d] text-xs uppercase tracking-widest">
          {subtitle}
        </span>
      </div>
      <p className="text-muted-foreground text-xs sm:text-sm max-w-md leading-relaxed mb-6">
        {description}
      </p>
      <button
        type="button"
        onClick={() => window.open(PLAN_UPGRADE_WHATSAPP_URL, "_blank", "noopener,noreferrer")}
        className="bg-[#25d366] hover:bg-[#20ba5a] text-[#062d1b] px-6 py-3 rounded-xl font-['Space_Grotesk'] font-bold text-xs uppercase tracking-wider transition-all shadow-md hover:scale-[1.02] active:scale-95 cursor-pointer border-none"
      >
        {ctaLabel}
      </button>
    </div>
  );
}
