import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useNavigate } from "react-router";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import svgPaths from "../../../imports/svg-h2gjocs89h";
import imgLoginRegistro from "figma:asset/47f7239cc7433af3270415eeec94f9bdbb11cd99.png";
import imgDecorativeScanlineEffect from "figma:asset/70a05c412757c6d4e1cffbb0780858880dce7a5a.png";
import { TitleBar } from "../../window";
import {
  supabase,
  formatSupabaseConnectivityError,
} from "../../../shared/lib/supabase";
import { isDesktopRuntime } from "../../../shared/lib/cloudAvailability";
import { SUPABASE_REFRESH_TOKEN_STORAGE_KEY } from "../../../shared/lib/supabaseAuthStorage";
import { signOutThisDevice } from "../../../shared/lib/signOutThisDevice";
import {
  BLOCKED_ACCOUNT_MESSAGE,
  UNLINKED_ACCOUNT_MESSAGE,
  resolveTenantAccessForSession,
} from "../../../shared/lib/resolveTenantUserFromAuth";
import { hydrateAuthStateAfterLogin, syncAuthClientAfterLogin, useAuth } from "../../../shared/hooks/useAuth";
import { defaultRouteForRol } from "../../../shared/lib/roleNav";
import { saveLocalDeviceSession } from "../../../shared/lib/localFirst";
import { consumeRememberedLogin } from "../../../shared/lib/rememberLoginStorage";
import {
  forgetWebLogin,
  readWebSavedLogins,
  rememberWebLogin,
} from "../../../shared/lib/webSavedLogins";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";

const LOGIN_NOTICE_KEY = "cloudix_login_notice";
const REFRESH_TOKEN_KEY = SUPABASE_REFRESH_TOKEN_STORAGE_KEY;
const REMEMBER_LOGIN_KEY = "cloudix_remember_login";

// Hoist static SVG paths to avoid re-creation
const ICONS = {
  email: svgPaths.p2b44ee60,
  password: svgPaths.p22917200,
  biometric: svgPaths.p3b4abf00,
  arrow: svgPaths.pce77c00,
  logo: svgPaths.p280a6f80
} as const;

// Hoist static JSX elements
const LOADING_SPINNER = (
  <div className="flex items-center gap-2">
    <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
  </div>
);

function extractRefreshTokenFromSignInPayload(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const maybeData = data as any;
  const direct = maybeData.refreshToken || maybeData.refresh_token;
  if (typeof direct === "string" && direct.trim().length > 0) return direct;
  const inSession = maybeData.session?.refreshToken || maybeData.session?.refresh_token;
  if (typeof inSession === "string" && inSession.trim().length > 0) return inSession;
  const inTokens = maybeData.tokens?.refreshToken || maybeData.tokens?.refresh_token;
  if (typeof inTokens === "string" && inTokens.trim().length > 0) return inTokens;
  return null;
}

function toWebSavedAccounts(emails: string[]) {
  return emails.map((email) => ({ id: email, email, hasPassword: false }));
}

export function Login() {
  const navigate = useNavigate();
  const { isAuthenticated, loading: authLoading, tenantUser } = useAuth();
  const [email, setEmail] = useState(!import.meta.env.PROD ? "test@test.com" : "");
  const [password, setPassword] = useState(!import.meta.env.PROD ? "lia2026" : "");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberLogin, setRememberLogin] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<Array<{ id: string; email: string; hasPassword: boolean }>>([]);
  const [savedAccountId, setSavedAccountId] = useState("");
  const [secureStorageAvailable, setSecureStorageAvailable] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const hasElectronUpdater = Boolean((window as any).electronAPI?.onUpdateEvents);
  const isDesktopAccountStore = Boolean(window.electronAPI?.listSavedAccounts);
  const canRememberLogin = secureStorageAvailable || !isDesktopAccountStore;

  // Auto-redirect if already authenticated (e.g. offline fallback succeeded)
  useEffect(() => {
    if (isAuthenticated && !authLoading && tenantUser) {
      const dest = defaultRouteForRol(tenantUser.rol);
      navigate(dest);
    }
  }, [isAuthenticated, authLoading, tenantUser, navigate]);

  // Updater states
  const [updatePhase, setUpdatePhase] = useState<'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error'>('idle');
  const [updatePercent, setUpdatePercent] = useState(0);

  useEffect(() => {
    setIsVisible(true);
    // Fix for Electron Windows bug: after unmounting the previous views (like on logout),
    // the renderer can lose character input focus while keeping command keys (backspace).
    // Ask the main process to focus both the native window and its webContents.
    // Trigger twice to handle any slow DOM transitions or route animation delays.
    const handleGlobalFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      console.log(`[LoginForm] GLOBAL focusin: targetId="${target?.id || ''}" tagName="${target?.tagName || ''}"`);
    };
    const handleGlobalFocusOut = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      const related = (e as any).relatedTarget as HTMLElement;
      console.log(`[LoginForm] GLOBAL focusout: targetId="${target?.id || ''}" tagName="${target?.tagName || ''}" relatedTargetId="${related?.id || ''}" relatedTargetTagName="${related?.tagName || ''}"`);
    };
    document.addEventListener("focusin", handleGlobalFocusIn, true);
    document.addEventListener("focusout", handleGlobalFocusOut, true);

    const timer1 = setTimeout(() => {
      console.log("[LoginForm] timer1 fired");
      const active = document.activeElement;
      const isTyping = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
      const hasFocus = document.hasFocus();
      console.log(`[LoginForm] timer1 check: isTyping=${isTyping}, hasFocus=${hasFocus}, activeElementId=${active?.id || ""}`);
      if (isTyping && hasFocus) {
        console.log("[LoginForm] timer1 skipped: user is already typing and window has focus");
        return;
      }
      window.focus();
      const focusRecovery = window.electronAPI?.ensureInputFocus?.();
      void Promise.resolve(focusRecovery).finally(() => {
        const activeNow = document.activeElement;
        const targetEl = (activeNow instanceof HTMLInputElement || activeNow instanceof HTMLTextAreaElement)
          ? activeNow
          : emailInputRef.current;
        if (targetEl) {
          console.log("[LoginForm] timer1 forcing caret repaint cycle on:", targetEl.id || "login-email");
          targetEl.blur();
          targetEl.style.transform = "translateZ(0)";
          requestAnimationFrame(() => {
            targetEl.style.transform = "";
            targetEl.focus();
          });
        }
      });
    }, 150);

    const timer2 = setTimeout(() => {
      console.log("[LoginForm] timer2 fired");
      const active = document.activeElement;
      const isTyping = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
      const hasFocus = document.hasFocus();
      console.log(`[LoginForm] timer2 check: isTyping=${isTyping}, hasFocus=${hasFocus}, activeElementId=${active?.id || ""}`);
      if (isTyping && hasFocus) {
        console.log("[LoginForm] timer2 skipped: user is already typing and window has focus");
        return;
      }
      window.focus();
      const focusRecovery = window.electronAPI?.ensureInputFocus?.();
      void Promise.resolve(focusRecovery).finally(() => {
        const activeNow = document.activeElement;
        const targetEl = (activeNow instanceof HTMLInputElement || activeNow instanceof HTMLTextAreaElement)
          ? activeNow
          : emailInputRef.current;
        if (targetEl) {
          console.log("[LoginForm] timer2 forcing caret repaint cycle on:", targetEl.id || "login-email");
          targetEl.blur();
          targetEl.style.transform = "translateZ(0)";
          requestAnimationFrame(() => {
            targetEl.style.transform = "";
            targetEl.focus();
          });
        }
      });
    }, 450);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      document.removeEventListener("focusin", handleGlobalFocusIn, true);
      document.removeEventListener("focusout", handleGlobalFocusOut, true);
    };
  }, []);
  useEffect(() => {
    const electron = (window as any).electronAPI;
    if (!electron?.onUpdateEvents) return;

    electron.getUpdateState().then((state: any) => {
      if (state) {
        setUpdatePhase(state.phase || 'idle');
        setUpdatePercent(state.percent || 0);
      }
    }).catch(() => {});

    const removeListeners = electron.onUpdateEvents({
      onChecking: () => setUpdatePhase('checking'),
      onUpdateAvailable: () => setUpdatePhase('available'),
      onUpdateNotAvailable: () => setUpdatePhase('idle'),
      onDownloadProgress: (progress: any) => {
        setUpdatePhase('downloading');
        setUpdatePercent(Math.round(progress.percent));
      },
      onUpdateDownloaded: () => setUpdatePhase('ready'),
      onUpdateError: () => setUpdatePhase('error')
    });

    return () => removeListeners();
  }, []);

  useEffect(() => {
    const stored = sessionStorage.getItem(LOGIN_NOTICE_KEY);
    if (stored) {
      setNotice(stored);
      sessionStorage.removeItem(LOGIN_NOTICE_KEY);
    }
  }, []);

  useEffect(() => {
    const listSavedAccounts = window.electronAPI?.listSavedAccounts;
    if (listSavedAccounts) {
      void listSavedAccounts().then(async (response) => {
        const available = Boolean(response?.data?.encryptionAvailable);
        setSecureStorageAvailable(available);
        const accounts = response?.data?.accounts ?? [];
        setSavedAccounts(accounts);
        if (accounts.length > 0) {
          const latestAccount = accounts[0];
          setSavedAccountId(latestAccount.id);
          setEmail(latestAccount.email);
          setRememberLogin(true);
          if (latestAccount.hasPassword && window.electronAPI?.getSavedAccountCredential) {
            try {
              const cred = await window.electronAPI.getSavedAccountCredential(latestAccount.id);
              if (cred?.data?.password) {
                setPassword(cred.data.password);
              }
            } catch (e) {
              console.warn("[LoginForm] Error auto-filling saved account password:", e);
            }
          }
        }
      }).catch(() => setSecureStorageAvailable(false));
    } else {
      let legacyEmail: string | null = null;
      try {
        const remembered = consumeRememberedLogin(localStorage, REMEMBER_LOGIN_KEY);
        legacyEmail = remembered.email;
      } catch {
        try {
          localStorage.removeItem(REMEMBER_LOGIN_KEY);
        } catch {
          // Ignore storage removal errors.
        }
      }

      let webEmails = readWebSavedLogins(localStorage);
      if (legacyEmail) {
        webEmails = rememberWebLogin(localStorage, legacyEmail);
      }

      if (webEmails.length > 0) {
        setSavedAccounts(toWebSavedAccounts(webEmails));
        setSavedAccountId(webEmails[0]);
        setEmail(webEmails[0]);
        setRememberLogin(true);
      }
    }
  }, []);

  const selectSavedAccount = useCallback(async (id: string) => {
    setSavedAccountId(id);
    if (!id) {
      setEmail("");
      setPassword("");
      setRememberLogin(false);
      return;
    }
    const account = savedAccounts.find((item) => item.id === id);
    if (!account) return;
    setEmail(account.email);
    setPassword("");
    setRememberLogin(true);
    if (!isDesktopAccountStore) {
      passwordInputRef.current?.focus();
      return;
    }
    const response = await window.electronAPI?.getSavedAccountCredential?.(id);
    if (response?.data?.password) {
      setPassword(response.data.password);
    }
  }, [isDesktopAccountStore, savedAccounts]);

  const deleteSavedAccount = useCallback(async (id: string) => {
    if (isDesktopAccountStore) {
      await window.electronAPI?.deleteSavedAccount?.(id);
    } else {
      forgetWebLogin(localStorage, id);
    }
    setSavedAccounts((accounts) => accounts.filter((account) => account.id !== id));
    if (savedAccountId === id) {
      setSavedAccountId("");
      setEmail("");
      setPassword("");
      setRememberLogin(false);
    }
  }, [isDesktopAccountStore, savedAccountId]);

  // Move interaction logic to event handler (Vercel best practice)
  const handleLogin = useCallback(async () => {
    if (isLoading) return;

    if (!email || !password) {
      setError("Por favor completa todos los campos");
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError("");

    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password
    });
    console.info("[AuthFlow] login response", {
      hasData: Boolean(data),
      hasUser: Boolean(data?.user),
      hasDirectRefreshToken:
        Boolean(data && typeof data === "object" && "refreshToken" in data),
    });

    if (authError) {
      console.error("[AuthFlow] login error", authError);
      const connectivity = formatSupabaseConnectivityError(authError);
      setIsLoading(false);
      setError(connectivity ?? (authError.message || "Error al iniciar sesión"));
      return;
    }

    syncAuthClientAfterLogin(data);

    localStorage.removeItem(REMEMBER_LOGIN_KEY);
    if (rememberLogin && secureStorageAvailable) {
      try {
        const saved = await window.electronAPI?.saveSavedAccount?.({ email, password });
        if (saved?.data) {
          setSavedAccounts((accounts) => [saved.data, ...accounts.filter((account) => account.id !== saved.data.id)]);
          setSavedAccountId(saved.data.id);
        }
      } catch {
        setError("No se pudo guardar esta cuenta en el almacén seguro del sistema.");
      }
    }

    const refreshToken = extractRefreshTokenFromSignInPayload(data);
    if (refreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
      console.info("[AuthFlow] login refresh token stored", {
        tokenLength: refreshToken.length,
      });
    } else {
      console.warn("[AuthFlow] login without refresh token in payload");
    }

    if (data?.user) {
      const access = await resolveTenantAccessForSession(data.user);
      if (access.status !== "active") {
        setError(access.status === "blocked" ? BLOCKED_ACCOUNT_MESSAGE : UNLINKED_ACCOUNT_MESSAGE);
        await signOutThisDevice();
        setIsLoading(false);
        return;
      }

      if (!isDesktopAccountStore) {
        const nextEmails = rememberLogin
          ? rememberWebLogin(localStorage, email)
          : forgetWebLogin(localStorage, email);
        setSavedAccounts(toWebSavedAccounts(nextEmails));
        setSavedAccountId(rememberLogin ? (nextEmails[0] ?? "") : "");
      }
      
      if (isDesktopRuntime()) {
        await saveLocalDeviceSession(
          access.row.tenant_id,
          data.user.id,
          data.user.email ?? "",
          access.row
        ).catch((err) => {
          console.warn("[LoginForm] saveLocalDeviceSession non-blocking error:", err);
        });
      }

      hydrateAuthStateAfterLogin(data.user, access.row);
      const dest = defaultRouteForRol(access.row.rol);
      navigate(dest);
    }
    setIsLoading(false);
  }, [email, isDesktopAccountStore, isLoading, password, navigate, rememberLogin, secureStorageAvailable]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleLogin();
    }
  }, [handleLogin]);

  // Memoize header section to avoid re-renders
  const header = useMemo(() => (
    <div className="relative shrink-0 w-full">
      <div className="content-stretch flex flex-col gap-2 sm:gap-2 items-center relative w-full">
        <div className="bg-[#262626] flex items-center justify-center px-px py-2 sm:py-3 relative rounded-[8px] sm:rounded-[12px] shrink-0 w-[48px] sm:w-[64px] transition-transform duration-300 hover:scale-110 hover:rotate-12">
          <div aria-hidden="true" className="absolute border border-[rgba(72,72,71,0.3)] border-solid inset-0 pointer-events-none rounded-[8px] sm:rounded-[12px]" />
          <div className="h-[20px] sm:h-[30px] relative shrink-0 w-[15px] sm:w-[22.5px]">
            <svg className="absolute block size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 22.5 30">
              <path d={ICONS.logo} fill="#FF906D" />
            </svg>
          </div>
        </div>
        <div className="pt-2 sm:pt-4">
          <div className="font-['Space_Grotesk',sans-serif] font-bold text-[#ff906d] text-[20px] sm:text-[28px] md:text-[36px] text-center tracking-[-1px] sm:tracking-[-1.8px] uppercase">
            Cloudix
          </div>
        </div>
        <div className="font-['Inter',sans-serif] text-[#adaaaa] text-[10px] sm:text-[12px] text-center tracking-[1px] sm:tracking-[1.2px] uppercase">
          Gastronomy Operating System
        </div>
      </div>
    </div>
  ), []);

  return (
    <div
      className="flex flex-col min-h-dvh w-full transition-opacity duration-300"
      style={{ opacity: isVisible ? 1 : 0 }}
    >
      <TitleBar />

      <div className="flex items-start sm:items-center justify-center p-3 sm:p-4 relative flex-1 w-full overflow-y-auto overflow-x-hidden">
      {/* Background */}
      <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
        <div className="absolute bg-background inset-0 transition-colors duration-300" />
        <div className="absolute inset-0 overflow-hidden">
          <img
            alt=""
            className="absolute h-full left-0 max-w-none top-0 w-full object-cover transition-transform duration-700 ease-out hover:scale-105"
            src={imgLoginRegistro}
          />
        </div>
        <div className="absolute bg-[rgba(14,14,14,0.9)] inset-0" />
      </div>

      {/* Main Card */}
      <div
        className="content-stretch flex flex-col gap-3 sm:gap-4 items-start w-full max-w-full sm:max-w-[400px] relative shrink-0 mx-auto my-2 sm:my-4 transition-all duration-500 ease-out"
        style={{
          transform: isVisible ? 'translateY(0)' : 'translateY(20px)',
          opacity: isVisible ? 1 : 0
        }}
      >
        {/* Ambient glow effects */}
        <div className="absolute bg-[rgba(255,144,109,0.1)] blur-[50px] left-[-96px] rounded-[9999px] size-[256px] top-[-96px] animate-pulse pointer-events-none" />
        <div className="absolute bg-[rgba(255,106,160,0.1)] blur-[50px] bottom-[-96px] right-[-96px] rounded-[9999px] size-[256px] animate-pulse delay-1000 pointer-events-none" />

        <div 
          className="backdrop-blur-[8px] bg-[rgba(38,38,38,0.6)] relative rounded-[8px] sm:rounded-[12px] shrink-0 w-full transition-all duration-300 hover:shadow-[0px_0px_40px_-10px_rgba(255,144,109,0.3)]"
        >
          <div className="overflow-clip rounded-[inherit] size-full">
            <div className="content-stretch flex flex-col gap-3 sm:gap-6 items-start p-3 sm:p-5 relative w-full">
              {/* Scanline overlay */}
              <div className="absolute inset-px opacity-3">
                <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={imgDecorativeScanlineEffect} />
              </div>

              {/* Header */}
              {header}

              {/* Post–Soporte u otros avisos */}
              {notice && (
                <div
                  className="bg-[rgba(89,238,80,0.08)] border border-[rgba(89,238,80,0.25)] rounded-[6px] sm:rounded-[8px] p-2 sm:p-3"
                  role="status"
                >
                  <div className="font-['Inter',sans-serif] text-[#59ee50] text-[11px] sm:text-[12px] text-center leading-relaxed">
                    {notice}
                  </div>
                </div>
              )}

              {/* Error Message */}
              {error && (
                <div
                  id="login-auth-error"
                  className="bg-[rgba(255,115,70,0.1)] border border-[#ff7346] rounded-[6px] sm:rounded-[8px] p-2 sm:p-3 transition-all duration-300 animate-shake"
                  role="alert"
                >
                  <div className="font-['Inter',sans-serif] text-[#ff7346] text-[11px] sm:text-[12px] text-center">
                    {error}
                  </div>
                </div>
              )}

              {/* Form */}
              <div className="relative shrink-0 w-full flex flex-col gap-3 sm:gap-4">
               {/* Email Input */}
                {savedAccounts.length > 0 && (
                  <div className="relative shrink-0 w-full group">
                    <label htmlFor="saved-login-account" className="block font-['Space_Grotesk',sans-serif] font-bold text-[#ff7346] text-[9px] sm:text-[10px] tracking-[0.8px] sm:tracking-[1px] uppercase mb-1 sm:mb-2">
                      Cuenta guardada
                    </label>
                    <div className="flex gap-2">
                      <Select
                        value={savedAccountId}
                        onValueChange={(val) => void selectSavedAccount(val)}
                      >
                        <SelectTrigger
                          id="saved-login-account"
                          className="min-w-0 flex-1 rounded-[8px] border border-[#484847] bg-[#131313] px-3 py-3 font-['Inter',sans-serif] text-[13px] text-white outline-none focus:border-[#ff906d] h-[44px]"
                        >
                          <SelectValue placeholder="Elegí una cuenta" />
                        </SelectTrigger>
                        <SelectContent className="rounded-[8px] border border-[#484847] bg-[#131313] text-white">
                          {savedAccounts.map((account) => (
                            <SelectItem
                              key={account.id}
                              value={account.id}
                              className="focus:bg-[#222] focus:text-white cursor-pointer text-[13px]"
                            >
                              {account.email}{isDesktopAccountStore && !account.hasPassword ? " (sin contraseña guardada)" : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <button type="button" disabled={!savedAccountId} onClick={() => savedAccountId && void deleteSavedAccount(savedAccountId)} aria-label="Eliminar cuenta guardada" className="rounded-[8px] border border-[#ff7346]/40 bg-[#ff7346]/10 px-3 text-[#ff906d] transition-colors hover:bg-[#ff7346]/20 disabled:cursor-not-allowed disabled:opacity-40">
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
                <div className="relative shrink-0 w-full group">
                  <label
                    htmlFor="login-email"
                    className="block font-['Space_Grotesk',sans-serif] font-bold text-[#ff7346] text-[9px] sm:text-[10px] tracking-[0.8px] sm:tracking-[1px] uppercase mb-1 sm:mb-2 transition-colors duration-300 group-hover:text-[#ff906d] cursor-pointer"
                  >
                    Correo
                  </label>
                  <div className="bg-[#131313] relative w-full rounded-[6px] sm:rounded-[8px] transition-all duration-300 group-hover:shadow-[0px_0px_20px_-5px_rgba(255,144,109,0.2)] focus-within:shadow-[0px_0px_20px_-5px_rgba(255,144,109,0.3)]">
                    <div className="flex items-center relative">
                      <div className="absolute left-3 sm:left-[18px] w-3 sm:w-[15px] transition-colors duration-300 group-hover:scale-110 pointer-events-none">
                        <svg className="block w-full" fill="none" viewBox="0 0 15.0408 16.6369">
                          <path d={ICONS.email} fill="#484847" />
                        </svg>
                      </div>
                      <input
                        ref={emailInputRef}
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => {
                          console.log("[LoginForm] email onChange:", e.target.value);
                          setEmail(e.target.value);
                        }}
                        onFocus={() => console.log("[LoginForm] email onFocus. Active element:", document.activeElement?.id)}
                        onBlur={(e) => console.log("[LoginForm] email onBlur. Related target:", e.relatedTarget?.id, "Active element:", document.activeElement?.id)}
                        placeholder="usuario@correo.com"
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? "login-auth-error" : undefined}
                        className="w-full bg-transparent font-['Inter',sans-serif] text-[14px] sm:text-[16px] text-white placeholder:text-[rgba(72,72,71,0.5)] pl-10 sm:pl-12 pr-4 py-3 sm:py-4 outline-none transition-colors duration-300"
                        onKeyDown={handleKeyDown}
                      />
                    </div>
                    <div aria-hidden="true" className="absolute border-[#484847] border-b border-solid inset-0 pointer-events-none rounded-[inherit] transition-colors duration-300 group-hover:border-[rgba(255,144,109,0.3)]" />
                  </div>
                </div>

                {/* Password Input */}
                <div className="relative shrink-0 w-full group">
                  <label
                    htmlFor="login-password"
                    className="block font-['Space_Grotesk',sans-serif] font-bold text-[#ff7346] text-[9px] sm:text-[10px] tracking-[0.8px] sm:tracking-[1px] uppercase mb-1 sm:mb-2 transition-colors duration-300 group-hover:text-[#ff906d] cursor-pointer"
                  >
                    Contraseña
                  </label>
                  <div className="bg-[#131313] relative w-full rounded-[6px] sm:rounded-[8px] transition-all duration-300 group-hover:shadow-[0px_0px_20px_-5px_rgba(255,144,109,0.2)] focus-within:shadow-[0px_0px_20px_-5px_rgba(255,144,109,0.3)]">
                    <div className="flex items-center relative">
                      <div className="absolute left-3 sm:left-[17px] w-4 sm:w-[19px] transition-colors duration-300 group-hover:scale-110 pointer-events-none">
                        <svg className="block w-full" fill="none" viewBox="0 0 19.1667 10">
                          <path d={ICONS.password} fill="#484847" />
                        </svg>
                      </div>
                      <input
                        ref={passwordInputRef}
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          console.log("[LoginForm] password onChange");
                          setPassword(e.target.value);
                        }}
                        onFocus={() => console.log("[LoginForm] password onFocus. Active element:", document.activeElement?.id)}
                        onBlur={(e) => console.log("[LoginForm] password onBlur. Related target:", e.relatedTarget?.id, "Active element:", document.activeElement?.id)}
                        placeholder="•••••••••••••"
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? "login-auth-error" : undefined}
                        className="w-full bg-transparent font-['Inter',sans-serif] text-[14px] sm:text-[16px] text-white placeholder:text-[rgba(72,72,71,0.5)] pl-10 sm:pl-12 pr-12 sm:pr-14 py-3 sm:py-4 outline-none transition-colors duration-300"
                        onKeyDown={handleKeyDown}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 sm:right-4 text-[rgba(72,72,71,0.8)] hover:text-[#ff906d] transition-colors duration-300 outline-none"
                        tabIndex={-1}
                      >
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                    <div aria-hidden="true" className="absolute border-[#484847] border-b border-solid inset-0 pointer-events-none rounded-[inherit] transition-colors duration-300 group-hover:border-[rgba(255,144,109,0.3)]" />
                  </div>
                </div>

                <label
                  htmlFor="login-remember"
                  className="group relative flex items-center justify-between gap-4 rounded-[8px] sm:rounded-[10px] bg-[rgba(19,19,19,0.9)] px-3 sm:px-4 py-3 cursor-pointer transition-all duration-300 hover:bg-[rgba(24,24,24,0.96)] hover:shadow-[0px_0px_20px_-8px_rgba(255,144,109,0.25)]"
                >
                  <div aria-hidden="true" className="absolute inset-0 rounded-[inherit] border border-[rgba(72,72,71,0.28)] transition-colors duration-300 group-hover:border-[rgba(255,144,109,0.26)]" />
                  <div className="relative flex items-center gap-3 min-w-0">
                    <input
                      id="login-remember"
                      type="checkbox"
                      checked={rememberLogin}
                      disabled={!canRememberLogin}
                      onChange={(e) => {
                        const nextChecked = e.target.checked;
                        setRememberLogin(nextChecked);
                        localStorage.removeItem(REMEMBER_LOGIN_KEY);
                      }}
                      className="peer sr-only"
                    />
                    <span className="relative flex size-[18px] sm:size-5 items-center justify-center rounded-[5px] border border-[rgba(72,72,71,0.7)] bg-[#101010] transition-all duration-300 peer-checked:border-[#ff906d] peer-checked:bg-[linear-gradient(180deg,rgba(255,144,109,0.22)_0%,rgba(255,106,160,0.18)_100%)] peer-checked:shadow-[0px_0px_16px_-6px_rgba(255,144,109,0.75)]">
                      <span className="h-2 w-2 rounded-full bg-[#ff906d] scale-0 opacity-0 transition-all duration-300 peer-checked:scale-100 peer-checked:opacity-100 peer-checked:shadow-[0px_0px_10px_0px_rgba(255,144,109,0.9)]" />
                    </span>
                    <div className="flex flex-col">
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[11px] sm:text-[12px] tracking-[0.08em] uppercase">
                        Recordar
                      </span>
                      <span className="font-['Inter',sans-serif] text-[#7c7c7c] text-[10px] sm:text-[11px] leading-relaxed">
                        {isDesktopAccountStore
                          ? secureStorageAvailable
                            ? "Guarda esta cuenta con el almacén seguro del sistema"
                            : "El almacén seguro no está disponible en este dispositivo"
                          : "Guarda el correo en este navegador"}
                      </span>
                    </div>
                  </div>
                </label>

                {/* Biometric Button (Comentado a pedido)
                <div
                  className="bg-[#262626] relative rounded-[8px] sm:rounded-[12px] shrink-0 w-full cursor-pointer transition-all duration-300 hover:bg-[#2a2a2a] hover:shadow-[0px_0px_20px_-5px_rgba(255,106,160,0.3)] active:scale-95"
                >
                  <div aria-hidden="true" className="absolute border border-[rgba(72,72,71,0.2)] border-solid inset-0 pointer-events-none rounded-[8px] sm:rounded-[12px] transition-colors duration-300 hover:border-[rgba(255,106,160,0.4)]" />
                  <div className="flex items-center justify-between px-3 sm:px-6 py-2 sm:py-4 relative w-full">
                    <div className="flex gap-2 sm:gap-3 items-center">
                      <div className="h-3 sm:h-4 w-3.5 sm:w-5 transition-transform duration-300 hover:rotate-180">
                        <svg className="block size-full" fill="none" viewBox="0 0 20 16">
                          <path d={ICONS.biometric} fill="#FF6AA0" />
                        </svg>
                      </div>
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-[11px] sm:text-[14px] text-white tracking-[-0.3px] sm:tracking-[-0.35px] uppercase">
                        Escaneo Biométrico
                      </span>
                    </div>
                    {BIOMETRIC_INDICATORS}
                  </div>
                </div>
                */}

                {/* Login Button */}
                <button
                  onClick={handleLogin}
                  disabled={isLoading}
                  className="flex items-center justify-center py-3 sm:py-4 rounded-[8px] sm:rounded-[12px] shadow-[0px_0px_20px_0px_rgba(255,144,109,0.4)] shrink-0 w-full cursor-pointer border-none disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-300 hover:shadow-[0px_0px_30px_0px_rgba(255,144,109,0.6)] hover:scale-[1.02] active:scale-95 disabled:hover:scale-100"
                  style={{ backgroundImage: "linear-gradient(172.248deg, rgb(255, 144, 109) 0%, rgb(255, 120, 77) 100%)" }}
                >
                  {isLoading ? (
                    <div className="flex items-center gap-2">
                      {LOADING_SPINNER}
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-[12px] sm:text-[14px] text-black text-center tracking-[1.2px] sm:tracking-[1.4px] uppercase">
                        Verificando...
                      </span>
                    </div>
                  ) : (
                    <span className="font-['Space_Grotesk',sans-serif] font-bold text-[12px] sm:text-[14px] text-black text-center tracking-[1.2px] sm:tracking-[1.4px] uppercase">
                      Iniciar Sesión
                    </span>
                  )}
                </button>
              </div>

              {/* Updater Info */}
              {hasElectronUpdater && updatePhase !== "idle" && (
                <div className="w-full mt-2 sm:mt-4 text-center font-['Inter',sans-serif] text-[11px] text-[#76777d] uppercase tracking-[0.05em] font-semibold">
                  {updatePhase === 'checking' && (
                    <div className="mt-1 bg-[rgba(38,38,38,0.6)] text-[#adaaaa] p-1.5 rounded-[4px]">Buscando actualizaciones...</div>
                  )}
                  {updatePhase === 'available' && (
                    <div className="mt-1 bg-[rgba(0,102,204,0.1)] text-[#5c9ce6] p-1.5 rounded-[4px] animate-pulse">Actualizaci?n disponible. Descargando...</div>
                  )}
                  {updatePhase === 'downloading' && (
                    <div className="mt-1 bg-[rgba(0,102,204,0.1)] text-[#5c9ce6] p-1.5 rounded-[4px]">Descargando: {updatePercent}%</div>
                  )}
                  {updatePhase === 'ready' && (
                    <div className="mt-1 bg-[rgba(89,238,80,0.1)] text-[#59ee50] p-1.5 rounded-[4px]">
                      Actualizaci?n lista. <button onClick={(e) => { e.preventDefault(); (window as any).electronAPI?.installUpdate(); }} className="underline hover:text-[#7dff75]">Instalar y reiniciar</button>
                    </div>
                  )}
                  {updatePhase === 'error' && (
                    <div className="mt-1 bg-[rgba(255,115,70,0.1)] text-[#ff7346] p-1.5 rounded-[4px]">Error de actualizaci?n</div>
                  )}
                </div>
              )}

              {/* Footer */}
              <div className="relative shrink-0 w-full flex flex-col gap-3 sm:gap-4 items-center">
                <button
                  type="button"
                  className="flex gap-2 sm:gap-2 items-center cursor-pointer transition-all duration-300 hover:gap-3 group bg-transparent border-0 p-0"
                  onClick={() => navigate('/register')}
                >
                  <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#ff6aa0] text-[11px] sm:text-[12px] tracking-[1.1px] sm:tracking-[1.2px] uppercase transition-colors duration-300 group-hover:text-[#ff906d]">
                    Registrar Nueva Unidad
                  </span>
                  <div className="relative size-[7px] sm:size-[9.333px] transition-transform duration-300 group-hover:translate-x-1">
                    <svg className="block size-full" fill="none" viewBox="0 0 9.33333 9.33333">
                      <path d={ICONS.arrow} fill="#FF6AA0" />
                    </svg>
                  </div>
                </button>

              </div>
            </div>
          </div>
          <div aria-hidden="true" className="absolute border border-[rgba(72,72,71,0.2)] border-solid inset-0 pointer-events-none rounded-[8px] sm:rounded-[12px] shadow-[0px_0px_40px_-10px_rgba(255,144,109,0.3)] transition-opacity duration-300 hover:opacity-50" />
        </div>
      </div>
    </div>
    </div>
  );
}
