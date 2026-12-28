import { useEffect, useState } from "react";
import { isAtomicCheckoutAvailable } from "../../../shared/lib/checkoutCommit";

type Pending = { tenantId: string; table: string; count: number; error: string | null };

/** Desktop only: moves this computer between local data with sync and working directly online. */
export function DataModeCard({ tenantId }: { tenantId: string | null }) {
  const api = window.electronAPI;
  const online = api?.onlineMode === true;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);

  useEffect(() => {
    void api?.getDataModeStatus?.().then((status) => {
      setPending(status.pending);
      if (status.savedMode === "online" && !online) {
        setMessage("Este equipo volvió al modo local porque quedaban datos sin subir. Vuelve a activar el modo online cuando terminen de subir.");
      }
    }).catch(() => undefined);
  }, [api, online]);

  if (!api?.setDataMode) return null;

  async function change() {
    if (!tenantId || !api?.setDataMode) return;
    setBusy(true);
    setMessage(null);
    try {
      if (!online && !(await isAtomicCheckoutAvailable(tenantId))) {
        setMessage("No se puede activar todavía: el servidor no respondió o le falta la función de cobro online.");
        return;
      }
      const result = await api.setDataMode(online ? "local" : "online");
      if (result.ok) {
        setMessage("Reiniciando la aplicación...");
        return;
      }
      setPending(result.pending);
      setMessage(result.reason === "pending"
        ? "No se cambió el modo: este equipo todavía tiene datos sin subir."
        : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } catch (error) {
      console.error("No se pudo cambiar el modo de datos:", error);
      setMessage("No se pudo cambiar el modo. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <section className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 flex flex-col gap-4">
      <div>
        <h2 className="font-['Space_Grotesk'] text-xl font-bold text-foreground">Modo de este equipo: {online ? "Online" : "Local con sincronización"}</h2>
        <p className="text-sm text-muted-foreground mt-1">
          {online
            ? "Trabaja directo con el servidor. Sin internet no se puede vender."
            : "En modo online todos los equipos ven lo mismo al instante, pero sin internet no se puede vender. Antes de cambiar se sube todo lo pendiente."}
        </p>
        {!online && (
          <p className="text-sm text-muted-foreground mt-2">
            Si otros dispositivos entran por la red local a este equipo, dejarán de conectarse: deben usar la dirección web.
          </p>
        )}
      </div>
      <div aria-live="polite" className="text-sm text-foreground">
        {message && <p>{message}</p>}
        {!online && pending.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-muted-foreground">
            {pending.map((row) => (
              <li key={`${row.tenantId}-${row.table}`}>
                {row.count} sin subir en {row.table}{row.tenantId !== tenantId && " (otro negocio de este equipo)"}{row.error && `: ${row.error}`}
              </li>
            ))}
          </ul>
        )}
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-foreground">La aplicación se reiniciará. ¿Continuar?</span>
          <button onClick={() => void change()} disabled={busy} className="bg-primary text-primary-foreground rounded-xl px-5 py-2.5 font-bold text-sm disabled:opacity-50 border-none cursor-pointer">
            {busy ? "Subiendo lo pendiente..." : "Sí, cambiar"}
          </button>
          <button onClick={() => setConfirming(false)} disabled={busy} className="rounded-xl px-5 py-2.5 text-sm text-foreground bg-transparent border border-border cursor-pointer disabled:opacity-50">Cancelar</button>
        </div>
      ) : (
        <button onClick={() => setConfirming(true)} className="self-start rounded-xl px-5 py-2.5 font-bold text-sm text-foreground bg-transparent border border-border cursor-pointer">
          {online ? "Volver al modo local" : "Cambiar a modo online"}
        </button>
      )}
    </section>
  );
}
