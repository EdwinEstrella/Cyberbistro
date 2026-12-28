import { useEffect, useState } from "react";
import { supabase } from "../../../shared/lib/supabase";
import { DataModeCard } from "./DataModeCard";
import { clearPerfSamples, percentile, rateSpeed, subscribePerf, summarizePerf, type SpeedRating } from "../../../shared/lib/perfMonitor";

const RATING: Record<SpeedRating, { label: string; className: string }> = {
  rapido: { label: "Rápido", className: "text-green-600 dark:text-green-400" },
  aceptable: { label: "Aceptable", className: "text-amber-700 dark:text-amber-400" },
  lento: { label: "Lento", className: "text-destructive" },
};
const TEST_ROUNDS = 8;

function Speed({ ms }: { ms: number }) {
  const rating = RATING[rateSpeed(ms)];
  return <span className={`font-bold tabular-nums ${rating.className}`}>{ms} ms</span>;
}

export function AjustesVelocidadTab({ tenantId }: { tenantId: string | null }) {
  const [summary, setSummary] = useState(() => summarizePerf());
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ms: number; failed: number } | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Batch bursts of requests into one repaint.
    const unsubscribe = subscribePerf(() => {
      timer ??= setTimeout(() => {
        timer = undefined;
        setSummary(summarizePerf());
      }, 300);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, []);

  async function runTest() {
    if (!tenantId) return;
    setTesting(true);
    const times: number[] = [];
    let failed = 0;
    for (let i = 0; i < TEST_ROUNDS; i++) {
      const start = performance.now();
      const { error } = await supabase.from("tenants").select("id").eq("id", tenantId).limit(1);
      if (error) failed++;
      else times.push(performance.now() - start);
    }
    setResult({ ms: Math.round(percentile(times, 0.5)), failed });
    setTesting(false);
  }

  const { overall, rows } = summary;
  return (
    <div className="flex flex-col gap-6">
    <DataModeCard tenantId={tenantId} />
    <section className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-['Space_Grotesk'] text-xl font-bold text-foreground">Medidor de velocidad</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Tiempo real de respuesta del servidor en este dispositivo desde que abriste la app.
          </p>
        </div>
        <button
          onClick={() => void runTest()}
          disabled={testing || !tenantId}
          className="bg-primary text-primary-foreground rounded-xl px-6 py-3 font-bold text-sm disabled:opacity-50 border-none cursor-pointer"
        >
          {testing ? "Midiendo..." : "Probar conexión"}
        </button>
      </div>

      <div aria-live="polite">
        {result && (
          <p className="text-sm text-foreground">
            {result.failed === TEST_ROUNDS
              ? "No hubo respuesta del servidor. Revisa la conexión a internet."
              : <>Conexión: <Speed ms={result.ms} /> por consulta ({RATING[rateSpeed(result.ms)].label}){result.failed > 0 && `, ${result.failed} de ${TEST_ROUNDS} fallaron`}.</>}
          </p>
        )}
      </div>

      {overall.count === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no hay consultas. Usa la app y vuelve aquí.</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
            <div><dt className="text-muted-foreground">Normal</dt><dd className="text-lg m-0"><Speed ms={overall.p50} /></dd></div>
            <div><dt className="text-muted-foreground">En los peores casos</dt><dd className="text-lg m-0"><Speed ms={overall.p95} /></dd></div>
            <div><dt className="text-muted-foreground">Consultas</dt><dd className="text-lg m-0 text-foreground tabular-nums">{overall.count}</dd></div>
            <div><dt className="text-muted-foreground">Con error</dt><dd className="text-lg m-0 text-foreground tabular-nums">{overall.errors}</dd></div>
          </dl>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-muted-foreground">
                <tr><th className="py-2 pr-4">Operación</th><th className="pr-4">Veces</th><th className="pr-4">Normal</th><th className="pr-4">Peores casos</th><th>Errores</th></tr>
              </thead>
              <tbody>
                {rows.slice(0, 15).map((row) => (
                  <tr key={row.name} className="border-t border-border text-foreground">
                    <td className="py-2 pr-4 break-all">{row.name}</td>
                    <td className="pr-4 tabular-nums">{row.count}</td>
                    <td className="pr-4"><Speed ms={row.p50} /></td>
                    <td className="pr-4"><Speed ms={row.p95} /></td>
                    <td className="tabular-nums">{row.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button onClick={() => { clearPerfSamples(); setResult(null); }} className="self-start text-sm text-muted-foreground underline bg-transparent border-none cursor-pointer p-0">
            Empezar de cero
          </button>
        </>
      )}
    </section>
    </div>
  );
}
