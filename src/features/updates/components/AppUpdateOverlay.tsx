import { useEffect, useRef } from "react";
import { Sparkles } from "lucide-react";
import { useAppUpdate } from "../AppUpdateContext";
import { getMandatoryNoticeText, getUpdateModalContent } from "../updateModalContent";

/**
 * Big centered update popup. Users ignore small notices, so a ready update takes the screen with one
 * obvious button. "Más tarde" (or Escape) snoozes it, except below the cloud minimum version: then a
 * downloaded update must be installed, and until it downloads a fixed notice keeps the app usable.
 * Focus goes to the dialog, not to the install button: barcode scanners send Enter and must not
 * install an update by accident in the middle of a sale.
 */
export function AppUpdateOverlay() {
  const {
    phase,
    updateKind,
    remoteVersion,
    downloadPercent,
    errorDetail,
    isUpdateCardVisible,
    mandatoryUpdate,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    closeUpdateCard,
  } = useAppUpdate();
  const dialogRef = useRef<HTMLDivElement>(null);

  const mandatory = mandatoryUpdate === "blocking";
  const content =
    isUpdateCardVisible || mandatory
      ? getUpdateModalContent({ phase, updateKind, remoteVersion, downloadPercent, errorDetail, mandatory })
      : null;
  const open = content !== null;

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => dialogRef.current?.focus());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!mandatory) closeUpdateCard();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, mandatory, closeUpdateCard]);

  if (!content) {
    if (mandatoryUpdate !== "pending") return null;
    return (
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[80] flex justify-center px-4"
      >
        <div className="max-w-[560px] rounded-full bg-primary px-5 py-2.5 text-center font-['Inter'] text-[13px] font-semibold text-primary-foreground shadow-lg">
          {getMandatoryNoticeText({ phase, downloadPercent })}
        </div>
      </div>
    );
  }

  const onPrimary = () => {
    if (content.primaryAction === "install") installUpdate();
    else if (content.primaryAction === "download") downloadUpdate();
    else if (content.primaryAction === "retry") {
      closeUpdateCard();
      checkForUpdates();
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm animate-in fade-in">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-update-title"
        tabIndex={-1}
        className="w-full max-w-[440px] rounded-[28px] border border-black/10 dark:border-white/10 bg-card p-8 text-center shadow-2xl outline-none animate-in zoom-in-95"
      >
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-primary/15 text-primary">
          <Sparkles className="h-10 w-10" aria-hidden="true" />
        </div>

        <h2
          id="app-update-title"
          className="mt-6 font-['Space_Grotesk'] text-[28px] font-bold leading-tight text-foreground"
        >
          {content.title}
        </h2>
        {content.version && (
          <div className="mt-2 font-['Inter'] text-[14px] font-semibold text-primary">{content.version}</div>
        )}
        <p className="mt-3 font-['Inter'] text-[15px] leading-relaxed text-muted-foreground">{content.message}</p>

        {content.progress !== null && (
          <div className="mt-6 h-3 w-full overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
            <div
              className="h-full bg-primary transition-[width] duration-300"
              style={{ width: `${content.progress}%` }}
            />
          </div>
        )}

        <button
          type="button"
          onClick={onPrimary}
          disabled={content.primaryAction === null}
          className="mt-8 w-full rounded-2xl bg-primary py-4 font-['Inter'] text-[17px] font-bold text-primary-foreground shadow-lg transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 border-none cursor-pointer"
        >
          {content.primaryLabel}
        </button>
        {content.secondaryLabel !== null && (
        <button
          type="button"
          onClick={closeUpdateCard}
          className="mt-3 w-full rounded-2xl bg-transparent py-3 font-['Inter'] text-[14px] font-semibold text-muted-foreground transition-all hover:bg-black/5 hover:text-foreground dark:hover:bg-white/5 border-none cursor-pointer"
        >
          {content.secondaryLabel}
        </button>
        )}
      </div>
    </div>
  );
}
