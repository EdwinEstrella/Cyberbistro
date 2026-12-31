import { useMemo, useSyncExternalStore } from "react";

const KEY = "cloudix-curso-vistas";
const CHANGED = "cloudix-curso-cambio";

// Con el almacenamiento bloqueado (modo privado) el curso funciona igual, sin guardar el avance.
function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

export function setLessonDone(slug: string, done: boolean) {
  const slugs = new Set(read().split(",").filter(Boolean));
  if (done) slugs.add(slug);
  else slugs.delete(slug);
  try {
    localStorage.setItem(KEY, [...slugs].join(","));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Lecciones vistas en este navegador. */
export function useDoneLessons(): ReadonlySet<string> {
  const saved = useSyncExternalStore(subscribe, read, () => "");
  return useMemo(() => new Set(saved.split(",").filter(Boolean)), [saved]);
}
