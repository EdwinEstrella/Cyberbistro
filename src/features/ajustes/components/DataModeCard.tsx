import { useEffect, useState } from "react";
import type { PendingUpload } from "../../../shared/lib/dataModeContracts";

const REFRESH_MS = 10_000;

/** Desktop only. Informative: the move to online happens by itself when the app opens. */
export function DataModeCard({ tenantId }: { tenantId: string | null }) {
  const api = window.electronAPI;
  const online = api?.onlineMode === true;
  const [pending, setPending] = useState<PendingUpload[] | null>(null);

  useEffect(() => {
    if (online || !api?.getDataModeStatus) return;
    const refresh = () => void api.getDataModeStatus?.().then((status) => setPending(status.pending)).catch(() => undefined);
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [api, online]);

  if (!api?.getDataModeStatus) return null;

  return (
    <section className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 flex flex-col gap-2">
      <h2 className="font-['Space_Grotesk'] text-xl font-bold text-foreground">
        {online ? "Este equipo trabaja online" : "Este equipo está pasando a online"}
      </h2>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {online
          ? "Todo se guarda directo en el servidor. Sin internet no se puede vender."
          : pending === null
            ? "Comprobando qué falta por subir..."
            : pending.length === 0
              ? "Ya se subió todo. Pasará a online la próxima vez que abras la aplicación."
              : "Todavía se están subiendo datos. Puedes seguir vendiendo; pasará a online solo cuando termine y vuelvas a abrir la aplicación."}
      </p>
      {!online && pending && pending.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          {pending.map((row) => (
            <li key={`${row.tenantId}-${row.table}`}>
              {row.count} sin subir en {row.table}{row.tenantId !== tenantId && " (otro negocio de este equipo)"}{row.error && `: ${row.error}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
