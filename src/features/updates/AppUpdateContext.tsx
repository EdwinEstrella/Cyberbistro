import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type { UpdateInfoPayload, UpdateStatePayload } from "@/shared/types/electron";
import { supabase } from "@/shared/lib/supabase";
import { decideBellAction } from "./bellAction";
import {
  isBelowMinimum,
  mandatoryRecheckDelay,
  resolveMandatoryUpdate,
  shouldRequestMandatoryCheck,
  type MandatoryUpdateState,
} from "./minimumVersion";
import { RELEASE_POLICY_POLL_MS, loadMinimumDesktopVersion } from "./releasePolicy";
import { WEB_VERSION_POLL_MS, shouldAutoOpenUpdateModal, snoozeUntil } from "./updateModalPolicy";
import { watchWebVersion } from "./webVersionWatcher";

export type AppUpdatePhase =
  | "idle"
  | "unsupported"
  | "checking"
  | "available"
  | "downloading"
  | "ready"
  | "error";

/** desktop: electron-updater installs a new release. web: a new deploy is applied by reloading. */
export type AppUpdateKind = "desktop" | "web";

type AppUpdateContextValue = {
  phase: AppUpdatePhase;
  updateKind: AppUpdateKind;
  remoteVersion: string | null;
  downloadPercent: number | null;
  errorDetail: string;
  isUpdateCardVisible: boolean;
  /** Below the cloud minimum version: pending while it downloads, blocking once it is ready. */
  mandatoryUpdate: MandatoryUpdateState;
  /** Campanita: hay actualización en curso o lista para instalar */
  hasUpdateBellAlert: boolean;
  checkForUpdates: () => void;
  downloadUpdate: () => void;
  installUpdate: () => void;
  showUpdateBellToast: () => void;
  openUpdateCard: () => void;
  closeUpdateCard: () => void;
};

const AppUpdateContext = createContext<AppUpdateContextValue | null>(null);

export function AppUpdateProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<AppUpdatePhase>(() =>
    typeof window !== "undefined" && window.electronAPI?.onUpdateEvents
      ? "idle"
      : "unsupported"
  );
  const [remoteVersion, setRemoteVersion] = useState<string | null>(null);
  const [downloadPercent, setDownloadPercent] = useState<number | null>(null);
  const [errorDetail, setErrorDetail] = useState("");
  const [isUpdateCardVisible, setIsUpdateCardVisible] = useState(false);
  const [updateKind, setUpdateKind] = useState<AppUpdateKind>("desktop");
  /** "Más tarde" on a ready update: the popup stays closed until this time, then reopens. */
  const [snoozedUntil, setSnoozedUntil] = useState<number | null>(null);
  /** True while a check started from the bell is pending, so its result gets a toast. */
  const manualCheckRef = useRef(false);
  /** Cloud minimum desktop version (last-known when offline); null = nobody is forced. */
  const [minimumVersion, setMinimumVersion] = useState<string | null>(null);
  const lastMandatoryCheckRef = useRef(0);

  const currentVersion = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "";
  const mandatoryUpdate = resolveMandatoryUpdate({
    belowMinimum: isBelowMinimum(currentVersion, minimumVersion),
    phase,
  });

  const hasUpdateBellAlert =
    phase === "available" || phase === "downloading" || phase === "ready" || phase === "error";

  const setPhaseState = useCallback(
    (next: AppUpdatePhase, extra?: { version?: string | null; percent?: number | null; error?: string }) => {
      setPhase(next);
      if (extra?.version !== undefined) setRemoteVersion(extra.version);
      if (extra?.percent !== undefined) setDownloadPercent(extra.percent);
      if (extra?.error !== undefined) setErrorDetail(extra.error);
      if (next !== "error" && extra?.error === undefined) setErrorDetail("");
    },
    []
  );

  const installUpdate = useCallback(() => {
    if (updateKind === "web") {
      window.location.reload();
      return;
    }
    window.electronAPI?.installUpdate?.();
  }, [updateKind]);

  const downloadUpdate = useCallback(() => {
    const api = window.electronAPI;
    if (!api?.downloadUpdate) return;
    setPhaseState("downloading", { percent: downloadPercent ?? 0 });
    setIsUpdateCardVisible(true);
    api.downloadUpdate();
  }, [downloadPercent, setPhaseState]);

  const checkForUpdates = useCallback(() => {
    const api = window.electronAPI;
    if (!api?.checkForUpdates) {
      toast.error("Las actualizaciones solo están disponibles en la app de escritorio.");
      return;
    }
    setPhaseState("checking", { percent: 0 });
    setIsUpdateCardVisible(false);
    api.checkForUpdates();
  }, [setPhaseState]);

  const showUpdateBellToast = useCallback(() => {
    const action = decideBellAction({
      hasUpdateBellAlert,
      phase,
      canCheck: Boolean(window.electronAPI?.checkForUpdates),
    });
    if (action === "open_card") {
      setIsUpdateCardVisible(true);
      return;
    }
    if (action === "wait") return;
    if (action === "unsupported") {
      toast.info("No hay actualizaciones pendientes en este momento.");
      return;
    }
    manualCheckRef.current = true;
    toast.info("Buscando actualizaciones...");
    checkForUpdates();
  }, [hasUpdateBellAlert, phase, checkForUpdates]);

  const openUpdateCard = useCallback(() => {
    setIsUpdateCardVisible(true);
  }, []);

  const closeUpdateCard = useCallback(() => {
    if (mandatoryUpdate === "blocking") return;
    setIsUpdateCardVisible(false);
    if (phase === "ready") setSnoozedUntil(snoozeUntil(Date.now()));
  }, [phase, mandatoryUpdate]);

  // Desktop: read the cloud minimum version at start, periodically, and when the window returns.
  useEffect(() => {
    if (!window.electronAPI?.onUpdateEvents) return;
    let cancelled = false;
    const refresh = () => {
      void loadMinimumDesktopVersion({
        fetchPolicy: async () => {
          const { data, error } = await supabase
            .from("app_release_policy")
            .select("min_desktop_version")
            .maybeSingle();
          if (error) throw error;
          return data;
        },
        storage: window.localStorage,
      }).then((minimum) => {
        if (!cancelled) setMinimumVersion(minimum);
      });
    };
    refresh();
    const timer = setInterval(refresh, RELEASE_POLICY_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Below the minimum: do not wait for the 2h periodic check; ask the updater (it auto-downloads).
  useEffect(() => {
    if (!shouldRequestMandatoryCheck({ mandatoryUpdate, phase })) return;
    const timer = setTimeout(() => {
      lastMandatoryCheckRef.current = Date.now();
      window.electronAPI?.checkForUpdates?.();
    }, mandatoryRecheckDelay(lastMandatoryCheckRef.current, Date.now()));
    return () => clearTimeout(timer);
  }, [mandatoryUpdate, phase]);

  // Open the popup by itself when an update is ready, and again when a "later" snooze runs out.
  useEffect(() => {
    if (phase !== "ready") return;
    const now = Date.now();
    if (shouldAutoOpenUpdateModal({ phase, snoozedUntil, now })) {
      setIsUpdateCardVisible(true);
      return;
    }
    const timer = setTimeout(() => setSnoozedUntil(null), (snoozedUntil ?? now) - now);
    return () => clearTimeout(timer);
  }, [phase, snoozedUntil]);

  // Web build: no electron-updater, so watch the deployed version.json for a new deploy.
  useEffect(() => {
    if (window.electronAPI?.onUpdateEvents) return;
    const currentBuildId = typeof __APP_BUILD_ID__ === "string" ? __APP_BUILD_ID__ : "";
    if (!import.meta.env.PROD || !currentBuildId) return;

    const watcher = watchWebVersion({
      currentBuildId,
      baseUrl: document.baseURI,
      intervalMs: WEB_VERSION_POLL_MS,
      fetchImpl: (input, init) => fetch(input, init),
      onNewVersion: (manifest) => {
        setUpdateKind("web");
        setPhaseState("ready", { version: manifest.version, percent: 100 });
      },
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") void watcher.check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      watcher();
    };
  }, [setPhaseState]);

  const hydrateFromState = useCallback(
    (state: UpdateStatePayload | null | undefined) => {
      if (!state) return;
      const phaseFromMain = state.phase === "unsupported" ? "idle" : state.phase;
      if (phaseFromMain === "ready") {
        setPhaseState("ready", {
          version: state.downloadedVersion ?? state.remoteVersion,
          percent: 100,
        });
      } else if (phaseFromMain === "downloading") {
        setPhaseState("downloading", {
          version: state.remoteVersion,
          percent: Number(state.percent) || 0,
        });
      } else if (phaseFromMain === "available") {
        setPhaseState("available", {
          version: state.remoteVersion,
          percent: 0,
        });
      } else if (phaseFromMain === "error") {
        setPhaseState("error", {
          version: state.remoteVersion,
          error: state.error || "",
        });
      } else {
        setPhaseState("idle", { percent: 0 });
      }
    },
    [setPhaseState]
  );

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onUpdateEvents) return;

    void api.getUpdateState?.().then((state) => hydrateFromState(state)).catch(() => {});

    return api.onUpdateEvents({
      onChecking: () => {
        setPhaseState("checking", { percent: 0 });
      },
      onUpdateAvailable: (info: UpdateInfoPayload) => {
        if (manualCheckRef.current) {
          manualCheckRef.current = false;
          setIsUpdateCardVisible(true);
        }
        setPhaseState("available", {
          version: info?.version ?? remoteVersion,
          percent: 0,
        });
      },
      onUpdateNotAvailable: () => {
        if (manualCheckRef.current) {
          manualCheckRef.current = false;
          toast.success("Ya tenés la última versión.");
        }
        if (phase !== "ready" && phase !== "downloading") {
          setPhaseState("idle", { percent: 0 });
        }
      },
      onDownloadProgress: (p) => {
        setPhaseState("downloading", {
          percent: Number(p.percent) || 0,
        });
      },
      onUpdateDownloaded: (info) => {
        setPhaseState("ready", {
          version: info?.version ?? remoteVersion,
          percent: 100,
        });
      },
      onUpdateError: (payload) => {
        const detail =
          typeof payload === "string"
            ? payload.trim()
            : payload && typeof payload === "object" && "message" in payload
            ? String((payload as { message?: string }).message ?? "").trim()
            : payload && typeof payload === "object" && "error" in payload
            ? String((payload as { error?: string }).error ?? "").trim()
            : "";
        if (manualCheckRef.current) {
          manualCheckRef.current = false;
          setIsUpdateCardVisible(true);
        }
        setPhase((prev) => {
          if (prev === "ready") return prev;
          return "error";
        });
        if (phase !== "ready") {
          setErrorDetail(detail);
        }
      },
    });
  }, [hydrateFromState, phase, remoteVersion, setPhaseState]);

  const value = useMemo(
    () => ({
      phase,
      updateKind,
      remoteVersion,
      downloadPercent,
      errorDetail,
      isUpdateCardVisible,
      mandatoryUpdate,
      hasUpdateBellAlert,
      checkForUpdates,
      downloadUpdate,
      installUpdate,
      showUpdateBellToast,
      openUpdateCard,
      closeUpdateCard,
    }),
    [
      phase,
      updateKind,
      remoteVersion,
      downloadPercent,
      errorDetail,
      isUpdateCardVisible,
      mandatoryUpdate,
      hasUpdateBellAlert,
      checkForUpdates,
      downloadUpdate,
      installUpdate,
      showUpdateBellToast,
      openUpdateCard,
      closeUpdateCard,
    ]
  );

  return (
    <AppUpdateContext.Provider value={value}>{children}</AppUpdateContext.Provider>
  );
}

export function useAppUpdate(): AppUpdateContextValue {
  const ctx = useContext(AppUpdateContext);
  if (!ctx) {
    throw new Error("useAppUpdate must be used within AppUpdateProvider");
  }
  return ctx;
}

/** Para componentes que pueden montarse fuera del provider (no debería pasar). */
export function useAppUpdateOptional(): AppUpdateContextValue | null {
  return useContext(AppUpdateContext);
}
