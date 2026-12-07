import type { AppUpdateKind, AppUpdatePhase } from "./AppUpdateContext";

export type UpdateModalAction = "install" | "download" | "retry";

export type UpdateModalContent = {
  title: string;
  /** "v12.1.60", or "" when the version is unknown. */
  version: string;
  /** One short line: people do not read long text. */
  message: string;
  primaryLabel: string;
  /** null = primary button disabled (download in progress). */
  primaryAction: UpdateModalAction | null;
  /** null = no dismiss button (mandatory update). */
  secondaryLabel: string | null;
  /** 0-100 while downloading, otherwise null. */
  progress: number | null;
};

export function getUpdateModalContent(input: {
  phase: AppUpdatePhase;
  updateKind: AppUpdateKind;
  remoteVersion: string | null;
  downloadPercent: number | null;
  errorDetail: string;
  /** Below the cloud minimum version: installing is the only way forward. */
  mandatory?: boolean;
}): UpdateModalContent | null {
  const version = input.remoteVersion ? `v${input.remoteVersion}` : "";

  switch (input.phase) {
    case "ready":
      if (input.mandatory) {
        return {
          title: "Actualización obligatoria",
          version,
          message: "Esta versión ya no es compatible. La app se reinicia sola en menos de un minuto.",
          primaryLabel: "Actualizar ahora",
          primaryAction: "install",
          secondaryLabel: null,
          progress: null,
        };
      }
      return {
        title: "¡Nueva versión lista!",
        version,
        message:
          input.updateKind === "web"
            ? "Se recarga la página en un segundo."
            : "La app se reinicia sola en menos de un minuto.",
        primaryLabel: "Actualizar ahora",
        primaryAction: "install",
        secondaryLabel: "Más tarde",
        progress: null,
      };
    case "available":
      return {
        title: "Hay una nueva versión",
        version,
        message: "Se descarga mientras sigues trabajando.",
        primaryLabel: "Descargar",
        primaryAction: "download",
        secondaryLabel: "Más tarde",
        progress: null,
      };
    case "downloading": {
      const progress = Math.round(Math.max(0, Math.min(100, Number(input.downloadPercent) || 0)));
      return {
        title: "Descargando actualización",
        version,
        message: "Puedes seguir trabajando. Te avisamos al terminar.",
        primaryLabel: `Descargando… ${progress}%`,
        primaryAction: null,
        secondaryLabel: "Ocultar",
        progress,
      };
    }
    case "error": {
      const detail = String(input.errorDetail || "").trim().slice(0, 80);
      return {
        title: "No se pudo actualizar",
        version,
        message: detail ? `Revisa tu conexión. (${detail})` : "Revisa tu conexión e intenta de nuevo.",
        primaryLabel: "Reintentar",
        primaryAction: "retry",
        secondaryLabel: "Cerrar",
        progress: null,
      };
    }
    default:
      return null;
  }
}

/** One line for the fixed notice shown while a mandatory update has not downloaded yet. */
export function getMandatoryNoticeText(input: { phase: AppUpdatePhase; downloadPercent: number | null }): string {
  if (input.phase === "downloading") {
    const progress = Math.round(Math.max(0, Math.min(100, Number(input.downloadPercent) || 0)));
    return `Actualización obligatoria: descargando… ${progress}%. Puedes seguir trabajando.`;
  }
  return "Actualización obligatoria pendiente. Se descarga sola cuando haya internet.";
}
