import { useState, useEffect, useCallback } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { SUPABASE_REFRESH_TOKEN_STORAGE_KEY } from '../lib/supabaseAuthStorage';
import { signOutThisDevice } from '../lib/signOutThisDevice';
import {
  readTenantSessionCache,
  writeTenantSessionCache,
  clearTenantSessionCache,
  type TenantSessionRow,
} from '../lib/tenantSessionCache';
import { resolveTenantAccessForSession } from '../lib/resolveTenantUserFromAuth';
import { getLocalDeviceSession, setLastTenantId, saveLocalDeviceSession, saveLicenseCache, loadLicenseCache, isLicenseValidOffline, isLocalFirstEnabled } from '../lib/localFirst';
import { isDesktopCloudUnavailable, isDesktopRuntime } from '../lib/cloudAvailability';
import { AuthRefreshCoordinator, type AuthRefreshTrigger } from '../lib/authRefreshCoordinator';
import { TenantAccessRealtimeOwner } from '../lib/tenantAccessRealtimeOwner';
import { advanceTenantAccessGeneration, shouldKeepValidatedAccess } from '../lib/tenantAccessLifecycle';

interface TenantUser {
  tenant_id: string;
  email: string;
  rol: string;
  nombre: string;
  plan: string;
  allowedBranchIds: string[];
  defaultBranchId: string | null;
  salesAccessGranted: boolean;
}

interface SharedAuthState {
  user: User | null;
  tenantUser: TenantUser | null;
  loading: boolean;
  tenantAccessDeniedReason: 'blocked' | 'unlinked' | null;
  accessValidationState: 'pending' | 'validated' | 'denied' | 'anonymous';
}

function rowToTenantUser(data: TenantSessionRow): TenantUser {
  return {
    tenant_id: data.tenant_id,
    email: data.email,
    rol: data.rol,
    nombre: data.nombre ?? '',
    plan: data.plan ?? 'basico',
    allowedBranchIds: data.allowed_branch_ids ?? [],
    defaultBranchId: data.default_branch_id ?? null,
    salesAccessGranted: data.sales_access_granted === true,
  };
}

const AUTH_RETRIES = 5;
const AUTH_LOG_PREFIX = '[AuthFlow]';
const REFRESH_BLOCK_MS = 30_000;
const REFRESH_TOKEN_KEY = SUPABASE_REFRESH_TOKEN_STORAGE_KEY;

let refreshInFlight: Promise<'ok' | 'unauthorized' | 'error'> | null = null;
let refreshBlockedUntil = 0;
let loadUserDataInFlight: Promise<void> | null = null;
let initializedOnce = false;
let activeConsumers = 0;
let cleanupGlobalListeners: (() => void) | null = null;

let isSigningOut = false;
const refreshCoordinator = new AuthRefreshCoordinator();
let tenantAccessTenantId: string | null = null;
let tenantAccessGeneration = 0;
let tenantAccessReconcileInFlight: Promise<void> | null = null;
let tenantAccessReconcileQueued = false;
let tenantAccessRealtimeOwner: TenantAccessRealtimeOwner | null = null;

const subscribers = new Set<() => void>();

const sharedState: SharedAuthState = {
  user: null,
  // A cache is only a hint. Never expose it as protected access before the
  // current backend session has validated the tenant boundary.
  tenantUser: null,
  loading: true,
  tenantAccessDeniedReason: null,
  accessValidationState: 'pending',
};

function logAuth(message: string, payload?: unknown): void {
  if (payload === undefined) console.info(`${AUTH_LOG_PREFIX} ${message}`);
  else console.info(`${AUTH_LOG_PREFIX} ${message}`, payload);
}

function notifySubscribers(): void {
  subscribers.forEach((fn) => fn());
}

function patchSharedState(patch: Partial<SharedAuthState>): void {
  sharedState.user = patch.user === undefined ? sharedState.user : patch.user;
  sharedState.tenantUser =
    patch.tenantUser === undefined ? sharedState.tenantUser : patch.tenantUser;
  sharedState.loading = patch.loading === undefined ? sharedState.loading : patch.loading;
  sharedState.tenantAccessDeniedReason =
    patch.tenantAccessDeniedReason === undefined
      ? sharedState.tenantAccessDeniedReason
      : patch.tenantAccessDeniedReason;
  sharedState.accessValidationState =
    patch.accessValidationState === undefined
      ? sharedState.accessValidationState
      : patch.accessValidationState;

  if (patch.tenantUser?.tenant_id && window.electronAPI?.activateTenant) {
    void window.electronAPI.activateTenant(patch.tenantUser.tenant_id).catch(() => undefined);
  }

  notifySubscribers();
}

function isValidatedSession(): boolean {
  return sharedState.accessValidationState === 'validated' && sharedState.tenantUser !== null;
}

function handleRealtimeTenantBlocked(tenantId: string): void {
  tenantAccessTenantId = tenantId;
  ensureTenantAccessRealtime(tenantId);
  tenantAccessGeneration = advanceTenantAccessGeneration();
  refreshBlockedUntil = Date.now() + REFRESH_BLOCK_MS;
  patchSharedState({
    tenantUser: null,
    tenantAccessDeniedReason: 'blocked',
    accessValidationState: 'denied',
  });
  void saveLicenseCache(tenantId, false, false)
    .then(() => logAuth('tenant access realtime: durable suspension marker saved', { tenantId }))
    .catch((error) => logAuth('tenant access realtime: suspension marker failed', error));
  logAuth('tenant access realtime: active -> blocked', { tenantId });
}

async function reconcileTenantAccessShared(reason: 'realtime' | 'fallback' | 'focus' | 'visibility'): Promise<void> {
  if (tenantAccessReconcileInFlight) {
    tenantAccessReconcileQueued = true;
    return;
  }
  if (!sharedState.user) return;
  const user = sharedState.user;
  const requestGeneration = tenantAccessGeneration;
  const operation = (async () => {
    const resolution = await resolveTenantAccessForSession(user);
    if (requestGeneration !== tenantAccessGeneration) return;
    if (resolution.status !== 'active') {
      if (shouldKeepValidatedAccess(resolution.status, isValidatedSession())) {
        logAuth('tenant access reconciliation: cloud unavailable, validated session kept', { reason });
        return;
      }
      if (resolution.status === 'blocked' && resolution.tenantId) handleRealtimeTenantBlocked(resolution.tenantId);
      else if (resolution.status === 'truly_unlinked') {
        tenantAccessGeneration = advanceTenantAccessGeneration();
        patchSharedState({ tenantUser: null, tenantAccessDeniedReason: 'unlinked', accessValidationState: 'denied' });
      } else {
        patchSharedState({ tenantUser: null, tenantAccessDeniedReason: null, accessValidationState: 'pending' });
      }
      logAuth('tenant access reconciliation denied', { reason, status: resolution.status });
      return;
    }

    tenantAccessTenantId = resolution.row.tenant_id;
    refreshBlockedUntil = 0;
    patchSharedState({
      tenantUser: rowToTenantUser(resolution.row),
      tenantAccessDeniedReason: null,
      accessValidationState: 'validated',
    });
    writeTenantSessionCache(user.id, resolution.row);
    ensureTenantAccessRealtime(resolution.row.tenant_id);
    if (isLocalFirstEnabled()) {
      try {
        await saveLocalDeviceSession(resolution.row.tenant_id, user.id, user.email ?? '', resolution.row);
      } catch (error) {
        logAuth('tenant access reconciliation: local session update failed', error);
      }
    }
    logAuth('tenant access reconciliation active', { reason, tenantId: resolution.row.tenant_id });
  })();
  tenantAccessReconcileInFlight = operation;
  try {
    await operation;
  } finally {
    if (tenantAccessReconcileInFlight === operation) {
      tenantAccessReconcileInFlight = null;
      if (tenantAccessReconcileQueued) {
        tenantAccessReconcileQueued = false;
        queueMicrotask(() => void reconcileTenantAccessShared('realtime'));
      }
    }
  }
}

function ensureTenantAccessRealtime(tenantId: string, userId = sharedState.user?.id): void {
  if (!tenantAccessRealtimeOwner) {
    tenantAccessRealtimeOwner = new TenantAccessRealtimeOwner(
      supabase,
      {
        onState: (changedTenantId, active) => {
          if (!active) handleRealtimeTenantBlocked(changedTenantId);
          else void reconcileTenantAccessShared('realtime');
        },
        onRevoked: () => clearSessionShared(),
        onReconnect: (reconnectedTenantId) => {
          if (tenantAccessTenantId === reconnectedTenantId) void reconcileTenantAccessShared('fallback');
        },
      },
    );
  }
  tenantAccessRealtimeOwner.start(tenantId, userId);
}

function isUnauthorizedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { status?: number; statusCode?: number; message?: string; error?: string; code?: string };
  const status = e.status ?? e.statusCode;
  if (status === 401 || status === 403) return true;
  if (e.code === 'refresh_token_not_found' || e.code === 'invalid_grant') return true;
  const msg = `${e.error ?? ''} ${e.message ?? ''} ${e.code ?? ''}`.toLowerCase();
  return (
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('invalid token') ||
    msg.includes('invalid refresh token') ||
    msg.includes('refresh token not found')
  );
}

function readRefreshToken(): string | null {
  const token = localStorage.getItem(REFRESH_TOKEN_KEY);
  return token && token.trim().length > 0 ? token : null;
}

function extractRefreshTokenFromPayload(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const maybeData = data as any;
  const direct = maybeData.refreshToken || maybeData.refresh_token;
  if (typeof direct === 'string' && direct.trim().length > 0) return direct;
  const inSession = maybeData.session?.refreshToken || maybeData.session?.refresh_token;
  if (typeof inSession === 'string' && inSession.trim().length > 0) return inSession;
  const inTokens = maybeData.tokens?.refreshToken || maybeData.tokens?.refresh_token;
  if (typeof inTokens === 'string' && inTokens.trim().length > 0) return inTokens;
  return null;
}

function extractAccessTokenFromPayload(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const maybeData = data as any;
  const direct = maybeData.accessToken || maybeData.access_token;
  if (typeof direct === 'string' && direct.trim().length > 0) return direct;
  const inSession = maybeData.session?.accessToken || maybeData.session?.access_token;
  if (typeof inSession === 'string' && inSession.trim().length > 0) return inSession;
  const inTokens = maybeData.tokens?.accessToken || maybeData.tokens?.access_token;
  if (typeof inTokens === 'string' && inTokens.trim().length > 0) return inTokens;
  return null;
}

function extractUserFromAuthPayload(data: unknown): User | null {
  if (!data || typeof data !== 'object') return null;
  const maybeData = data as {
    user?: unknown;
    session?: { user?: unknown };
  };
  if (maybeData.user && typeof maybeData.user === 'object') {
    return maybeData.user as User;
  }
  if (maybeData.session?.user && typeof maybeData.session.user === 'object') {
    return maybeData.session.user as User;
  }
  return null;
}

function syncSdkSession(data: unknown): void {
  const accessToken = extractAccessTokenFromPayload(data);
  if (accessToken) {
    void window.electronAPI?.setPayrollSyncAccessToken?.(accessToken).catch(() => undefined);
    // Authenticate the Realtime socket with the user JWT. Without this the
    // socket connects as `anon`, and RLS silently filters out postgres_changes
    // for tenant tables, so cloud→local pulls fall back to the 30s poll. With
    // the token set, change events arrive immediately and trigger a pull.
    void Promise.resolve(supabase.realtime.setAuth(accessToken)).catch(() => undefined);
  }
}

function clearSessionShared(): void {
  tenantAccessRealtimeOwner?.stop();
  tenantAccessRealtimeOwner = null;
  tenantAccessTenantId = null;
  tenantAccessGeneration = advanceTenantAccessGeneration();
  clearTenantSessionCache();
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  import('../lib/localFirst').then(m => {
    m.getLastTenantId().then(tenantId => {
      if (tenantId) m.invalidateLocalSessionContext(tenantId);
    });
  });
  void window.electronAPI?.setPayrollSyncAccessToken?.(null).catch(() => undefined);
  // Drop the Realtime socket back to the anon key so it stops receiving
  // tenant change events after logout.
  void Promise.resolve(supabase.realtime.setAuth(null)).catch(() => undefined);
  patchSharedState({ user: null, tenantUser: null, tenantAccessDeniedReason: null, accessValidationState: 'anonymous', loading: false });
}

function userFromLocalDeviceSession(session: Awaited<ReturnType<typeof getLocalDeviceSession>>): User | null {
  if (!session) return null;
  return {
    id: session.user_id,
    email: session.email,
    app_metadata: {},
    user_metadata: {},
    aud: '',
    created_at: '',
  } as unknown as User;
}

function hydrateAuthStateFromLocalDeviceSession(
  session: NonNullable<Awaited<ReturnType<typeof getLocalDeviceSession>>>
): User {
  const localUser = userFromLocalDeviceSession(session)!;
  const tenantRow = session.tenant_user_row as unknown as TenantSessionRow;
  writeTenantSessionCache(localUser.id, tenantRow);
  setLastTenantId(session.tenant_id);
  patchSharedState({
    user: localUser,
    tenantUser: rowToTenantUser(tenantRow),
    tenantAccessDeniedReason: null,
    accessValidationState: 'validated',
    loading: false,
  });
  logAuth('loadUserData:local-session-fast-path', {
    userId: localUser.id,
    email: localUser.email,
    tenantId: session.tenant_id,
  });
  return localUser;
}

export function hydrateAuthStateAfterLogin(user: User, tenantRow: TenantSessionRow): void {
  writeTenantSessionCache(user.id, tenantRow);
  setLastTenantId(tenantRow.tenant_id);
  refreshBlockedUntil = 0;
  initializedOnce = true;
  patchSharedState({
    user,
    tenantUser: rowToTenantUser(tenantRow),
    tenantAccessDeniedReason: null,
    accessValidationState: 'validated',
    loading: false,
  });
  logAuth('hydrate-after-login', {
    userId: user.id,
    tenantId: tenantRow.tenant_id,
    rol: tenantRow.rol,
  });
}

export function syncAuthClientAfterLogin(data: unknown): void {
  syncSdkSession(data);
}

async function loadUserDataShared(opts?: { silent?: boolean; force?: boolean; refreshedUser?: User | null }): Promise<void> {
  if (loadUserDataInFlight) {
    await loadUserDataInFlight;
    return;
  }

  loadUserDataInFlight = (async () => {
    const silent = opts?.silent === true;
    logAuth('loadUserData:start', { silent });
    if (!silent) patchSharedState({ loading: true });

    try {
      // A denied tenant is terminal for this session. Do not hydrate the same
      // IndexedDB snapshot again on focus, visibility, or realtime callbacks.
      if (sharedState.tenantAccessDeniedReason && !opts?.force) {
        logAuth('loadUserData:skipped-after-tenant-denial');
        return;
      }
      let u: User | null = null;
      let hydratedFromLocalSession = false;
      let validatedOnlineSession = false;
      const accessRequestGeneration = tenantAccessGeneration;
      const storedToken = readRefreshToken();
      const localFirstRuntime = isLocalFirstEnabled();
      const cloudUnavailable = localFirstRuntime ? await isDesktopCloudUnavailable() : !navigator.onLine;
      const canReachCloud = navigator.onLine && !cloudUnavailable;

      const hydrateLocalFallback = async (): Promise<boolean> => {
        if (!localFirstRuntime || hydratedFromLocalSession) return hydratedFromLocalSession;
        const localSession = await getLocalDeviceSession();
        if (!localSession) return false;

        const licenseCache = await loadLicenseCache(localSession.tenant_id);
        u = userFromLocalDeviceSession(localSession);
        tenantAccessTenantId = localSession.tenant_id;
        hydratedFromLocalSession = true;

        if (licenseCache && !isLicenseValidOffline(licenseCache)) {
          patchSharedState({
            user: u,
            tenantUser: null,
            tenantAccessDeniedReason: 'blocked',
            accessValidationState: 'denied',
            loading: false,
          });
          logAuth('loadUserData:local-suspension-marker-kept-denied', { tenantId: localSession.tenant_id });
          return true;
        }

        u = hydrateAuthStateFromLocalDeviceSession(localSession);
        patchSharedState({ accessValidationState: 'validated' });
        return true;
      };

      if (canReachCloud) {
        // Keep validated access mounted while refreshing the same tenant. Clearing it
        // here remounts protected routes and causes payment/realtime effects to fire
        // again even though the tenant did not change.
        const keepValidatedTenant =
          sharedState.accessValidationState === 'validated' &&
          sharedState.tenantUser !== null;
        if (!keepValidatedTenant) {
          patchSharedState({ tenantUser: null, accessValidationState: 'pending' });
        }
      }

      // Local-first means a validated local session remains usable whenever
      // the cloud endpoint is unavailable, even if Windows still reports Wi-Fi.
      if (!canReachCloud) {
        await hydrateLocalFallback();
      }

      if (opts?.refreshedUser && canReachCloud) {
        // The caller has just rotated the token: rotating it again only adds a round trip.
        u = opts.refreshedUser;
        validatedOnlineSession = true;
      } else if (storedToken && canReachCloud) {
        logAuth('bootstrap refresh:start', { tokenLength: storedToken.length });
        const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession({
          refresh_token: storedToken,
        });

        if (!refreshError) {
          syncSdkSession(refreshed);
          const rotated = extractRefreshTokenFromPayload(refreshed);
          if (rotated) localStorage.setItem(REFRESH_TOKEN_KEY, rotated);
          const refreshedUser = extractUserFromAuthPayload(refreshed);
          logAuth('bootstrap refresh:ok', {
            rotatedToken: Boolean(rotated),
            hasUserInPayload: Boolean(refreshedUser),
          });

          if (refreshedUser) {
            u = refreshedUser;
            validatedOnlineSession = true;
            patchSharedState({ user: u });
            logAuth('loadUserData:user-ok-from-bootstrap-refresh-payload', {
              userId: u.id,
              email: u.email,
            });
          } else {
            const { data: authDataAfterRefresh, error: authErrorAfterRefresh } =
              await supabase.auth.getUser();
            if (!authErrorAfterRefresh && authDataAfterRefresh?.user) {
              u = authDataAfterRefresh.user;
              validatedOnlineSession = true;
              patchSharedState({ user: u });
              logAuth('loadUserData:user-ok-after-bootstrap-refresh', {
                userId: u.id,
                email: u.email,
              });
            } else {
              logAuth('bootstrap refresh:no-user-after-refresh', {
                hasAuthError: Boolean(authErrorAfterRefresh),
              });
            }
          }
        } else if (isUnauthorizedError(refreshError)) {
          refreshBlockedUntil = Date.now() + REFRESH_BLOCK_MS;
          localStorage.removeItem(REFRESH_TOKEN_KEY);
          logAuth('bootstrap refresh unauthorized -> token removed', refreshError);
          if (hydratedFromLocalSession) {
            clearSessionShared();
            return;
          }
        } else {
          logAuth('bootstrap refresh transient error', refreshError);
          await hydrateLocalFallback();
        }
      } else if (storedToken && !canReachCloud) {
        logAuth('bootstrap refresh:skipped-offline');
        // Still set the token on the client so it can be used if we come back online
      }

      if (!u && !storedToken && !hydratedFromLocalSession) {
        logAuth('loadUserData:no-token-no-local-session -> anonymous');
        patchSharedState({ user: null, tenantUser: null, accessValidationState: 'anonymous', loading: false });
        return;
      }

      if (!u) {
        logAuth('loadUserData:no-user-after-refresh', { hasStoredRefreshToken: Boolean(storedToken) });

        if (!canReachCloud) {
          logAuth('loadUserData:offline-no-user -> skipping auth retries');
          return;
        }

        const attempts = hydratedFromLocalSession ? 1 : AUTH_RETRIES;
        for (let attempt = 0; attempt < attempts; attempt++) {
          logAuth('auth attempt', { attempt: attempt + 1, total: attempts });
          if (attempt > 0) await new Promise((r) => setTimeout(r, 280 * attempt));

          const { data, error } = await supabase.auth.getUser();
          if (error) {
            logAuth('getCurrentUser:error', error);
            if (isUnauthorizedError(error)) break;
            continue;
          }
          if (data?.user) {
            u = data.user;
            validatedOnlineSession = true;
            break;
          }
        }

        if (!u) {
          const restored = await hydrateLocalFallback();
          if (!restored) return;
        }
      }

      if (!u) return;

      if (hydratedFromLocalSession && !validatedOnlineSession) {
        logAuth('loadUserData:local-session-kept-without-online-validation');
        return;
      }

      patchSharedState({ user: u });
      logAuth('loadUserData:user-ok', { userId: u.id, email: u.email });

      const cached = readTenantSessionCache();
      if (cached?.authUserId === u.id) {
        patchSharedState({ tenantUser: rowToTenantUser(cached) });
        logAuth('tenant cache hit', { tenantId: cached.tenant_id, rol: cached.rol });
      }

      if (canReachCloud) {
        const access = await resolveTenantAccessForSession(u);
        if (accessRequestGeneration !== tenantAccessGeneration) return;
        if (access.status === 'active') {
          tenantAccessTenantId = access.row.tenant_id;
          patchSharedState({
            tenantUser: rowToTenantUser(access.row),
            tenantAccessDeniedReason: null,
            accessValidationState: 'validated',
          });
          writeTenantSessionCache(u.id, access.row);
          ensureTenantAccessRealtime(access.row.tenant_id);
          logAuth('tenant resolved from backend', {
            tenantId: access.row.tenant_id,
            rol: access.row.rol,
          });

          // Update local device session in IndexedDB for desktop offline support
          if (isLocalFirstEnabled()) {
            try {
              await saveLocalDeviceSession(access.row.tenant_id, u.id, u.email ?? '', access.row);
              logAuth('loadUserData:updated-local-session-with-fresh-plan');
            } catch (err) {
              logAuth('loadUserData:saveLocalDeviceSessionError', err);
            }
          }
        } else {
          const blockedTenantId = (access.status === 'blocked' ? access.tenantId : undefined) ?? tenantAccessTenantId;
          if (access.status === 'blocked' && blockedTenantId) {
            handleRealtimeTenantBlocked(blockedTenantId);
          } else if (access.status === 'truly_unlinked') {
            clearTenantSessionCache();
            patchSharedState({ tenantUser: null, tenantAccessDeniedReason: 'unlinked', accessValidationState: 'denied' });
          } else if (shouldKeepValidatedAccess(access.status, isValidatedSession())) {
            logAuth('loadUserData: cloud unavailable, validated session kept');
          } else {
            patchSharedState({ tenantUser: null, tenantAccessDeniedReason: null, accessValidationState: 'pending' });
          }
          refreshBlockedUntil = Date.now() + REFRESH_BLOCK_MS;
          logAuth('tenant not resolved from backend', { reason: access.status });

          if (access.status === 'truly_unlinked' && isDesktopRuntime()) {
            try {
              const m = await import('../lib/localFirst');
              await m.invalidateLocalSessionContext(await m.getLastTenantId());
              logAuth('invalidated local session context because access was denied');
            } catch (err) {
              logAuth('error clearing local device session', err);
            }
          }
        }
      } else {
        logAuth('tenant resolution:skipped-offline (using cache)');
      }
    } catch (err) {
      console.error('Error loading user data:', err);
    } finally {
      if (!silent) patchSharedState({ loading: false });
      logAuth('loadUserData:end', { silent });
    }
  })();

  try {
    await loadUserDataInFlight;
  } finally {
    loadUserDataInFlight = null;
  }
}

async function doRefreshShared(source: AuthRefreshTrigger = 'manual'): Promise<void> {
  if (isSigningOut) {
    logAuth(`refresh skipped [${source}] (signing out)`);
    return;
  }

  if (!navigator.onLine) {
    logAuth(`refresh skipped [${source}] (offline)`);
    return;
  }
  if (await isDesktopCloudUnavailable()) {
    logAuth(`refresh skipped [${source}] (cloud unavailable; local session kept)`);
    return;
  }

  const currentUser = sharedState.user;
  const storedToken = readRefreshToken();

  if (!currentUser && !storedToken) {
    logAuth(`refresh skipped [${source}] (anonymous)`);
    return;
  }

  if (sharedState.tenantAccessDeniedReason) {
    if (!refreshCoordinator.shouldRefresh(source)) {
      logAuth(`tenant access reconciliation skipped [${source}] (deduplicated restore burst)`);
      return;
    }
    const reason = source === 'focus' ? 'focus' : source === 'visibility' ? 'visibility' : 'fallback';
    logAuth(`tenant access reconciliation triggered [${source}]`);
    await reconcileTenantAccessShared(reason);
    return;
  }

  if (!refreshCoordinator.shouldRefresh(source)) {
    logAuth(`refresh skipped [${source}] (deduplicated restore burst)`);
    return;
  }

  logAuth(`refresh triggered [${source}]`, {
    hasUser: Boolean(currentUser),
    hasStoredRefresh: Boolean(storedToken),
  });

  if (Date.now() < refreshBlockedUntil) {
    logAuth('refreshSession:skip-blocked');
    return;
  }

  if (refreshInFlight) {
    logAuth(`refresh skipped [${source}] (in-flight)`);
    await refreshInFlight;
    return;
  }

  let justRefreshedUser: User | null = null;
  refreshInFlight = (async (): Promise<'ok' | 'unauthorized' | 'error'> => {
    const storedToken = readRefreshToken();
    if (!storedToken) {
      logAuth(`refreshSession:no-token-stored -> loadUserData [${source}]`);
      await loadUserDataShared({ silent: true, force: source === 'manual' });
      return 'ok';
    }

    try {
    } catch {
      /* ignore */
    }

    const { data, error } = await supabase.auth.refreshSession({
        refresh_token: storedToken,
    });

    if (error) {
      logAuth('refreshSession:error', error);
      if (isUnauthorizedError(error)) {
        refreshBlockedUntil = Date.now() + REFRESH_BLOCK_MS;
        logAuth('refreshSession:unauthorized -> clearing session');
        clearSessionShared();
        return 'unauthorized';
      }
      logAuth('refreshSession:transient-error -> keeping session');
      return 'error';
    }

    syncSdkSession(data);
    const refreshToken = extractRefreshTokenFromPayload(data);
    if (refreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
      logAuth('refreshSession:ok -> token updated');
    } else {
      logAuth('refreshSession:ok');
    }

    const refreshedUser = extractUserFromAuthPayload(data);
    if (refreshedUser) {
      justRefreshedUser = refreshedUser;
      patchSharedState({ user: refreshedUser });
      logAuth('refreshSession:ok -> user updated from payload', { userId: refreshedUser.id });
    }

    refreshBlockedUntil = 0;
    lastSessionRefreshAt = Date.now();
    return 'ok';
  })();

  const result = await refreshInFlight;
  refreshInFlight = null;
  if (result === 'ok') {
    await loadUserDataShared({ silent: true, force: source === 'manual', refreshedUser: justRefreshedUser });
  }
}

/** Intervalo de rotación: el cliente PostgREST no pasa por el `request()` del SDK, así que renovamos antes de que venza el access. */
const SESSION_ROTATE_MS = 9 * 60 * 1000;
/** Switching windows back and forth must not re-run the whole session check each time. */
const FOCUS_REFRESH_MIN_MS = 60 * 1000;
let lastSessionRefreshAt = 0;

function refreshOnReturn(source: 'focus' | 'visibility'): void {
  if (Date.now() - lastSessionRefreshAt < FOCUS_REFRESH_MIN_MS) return;
  void doRefreshShared(source);
}

function ensureGlobalListeners(): void {
  if (cleanupGlobalListeners) return;
  const onFocus = () => refreshOnReturn('focus');
  const onVisibility = () => {
    if (document.visibilityState === 'visible') refreshOnReturn('visibility');
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibility);
  const intervalId = window.setInterval(() => void doRefreshShared('interval'), SESSION_ROTATE_MS);
  logAuth('listeners attached', {
    events: ['focus', 'visibilitychange', `interval:${SESSION_ROTATE_MS}ms`],
  });
  cleanupGlobalListeners = () => {
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisibility);
    window.clearInterval(intervalId);
    logAuth('listeners detached');
    cleanupGlobalListeners = null;
  };
}

/**
 * Renueva el access token cuando hay refresh en localStorage (flujo mobile / `isServerMode`).
 * Útil antes de operaciones PostgREST (p. ej. facturar): esas rutas no disparan el retry 401 del `HttpClient`.
 *
 * Espera primero a que el bootstrap (`loadUserDataShared`) termine —si está en curso—
 * para evitar dos `refreshSession()` concurrentes que compitan por el mismo token.
 */
export async function ensureAuthSessionFresh(): Promise<void> {
  if (!navigator.onLine) {
    logAuth('ensureAuthSessionFresh:skipped-offline');
    return;
  }
  if (await isDesktopCloudUnavailable()) {
    logAuth('ensureAuthSessionFresh:skipped-cloud-unavailable');
    return;
  }
  if (loadUserDataInFlight) {
    await loadUserDataInFlight;
  }
  if (sharedState.tenantAccessDeniedReason) {
    await reconcileTenantAccessShared('fallback');
    return;
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const session = sessionData.session;
  if (session?.expires_at && (session.expires_at * 1000 - Date.now() > 2 * 60 * 1000)) {
    return;
  }

  await doRefreshShared();
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(sharedState.user);
  const [tenantUser, setTenantUser] = useState<TenantUser | null>(sharedState.tenantUser);
  const [loading, setLoading] = useState(sharedState.loading);
  const [tenantAccessDeniedReason, setTenantAccessDeniedReason] = useState(sharedState.tenantAccessDeniedReason);
  const [accessValidationState, setAccessValidationState] = useState(sharedState.accessValidationState);

  useEffect(() => {
    const sync = () => {
      setUser(sharedState.user);
      setTenantUser(sharedState.tenantUser);
      setLoading(sharedState.loading);
      setTenantAccessDeniedReason(sharedState.tenantAccessDeniedReason);
      setAccessValidationState(sharedState.accessValidationState);
    };
    subscribers.add(sync);
    activeConsumers += 1;
    sync();

    ensureGlobalListeners();
    if (!initializedOnce || sharedState.user == null) {
      initializedOnce = true;
      logAuth('mount: auth load', { reason: sharedState.user ? 'first-mount' : 'missing-user' });
      void loadUserDataShared({ silent: false });
    }

    return () => {
      subscribers.delete(sync);
      activeConsumers = Math.max(0, activeConsumers - 1);
      if (activeConsumers === 0 && cleanupGlobalListeners) {
        cleanupGlobalListeners();
      }
    };
  }, []);

  const signOut = useCallback(async () => {
    isSigningOut = true;
    logAuth('signOut:start');
    
    // Clear localFirst session BEFORE doing network/storage clearing
    const currentTenantId = sharedState.tenantUser?.tenant_id;
    if (currentTenantId && isLocalFirstEnabled()) {
      try {
        const m = await import('../lib/localFirst');
        await m.clearLocalDeviceSession(currentTenantId);
        logAuth('signOut:clearedLocalSession');
      } catch (err) {
        logAuth('signOut:localFirstClearError', err);
      }
    }

    try {
      const { error } = await signOutThisDevice();
      if (error) console.error('Error signing out:', error);
    } catch (e) {
      console.error('Exception signing out:', e);
    } finally {
      refreshInFlight = null;
      loadUserDataInFlight = null;
      refreshBlockedUntil = 0;
      refreshCoordinator.reset();
      initializedOnce = false;
      clearSessionShared();
      isSigningOut = false;
      logAuth('signOut:done');
    }
  }, []);

  const refreshSession = useCallback((opts?: { showLoading?: boolean }) => {
    void loadUserDataShared({ silent: opts?.showLoading !== true, force: true });
  }, []);

  const cachedRow = user ? readTenantSessionCache() : null;
  const cacheBelongsToUser = cachedRow != null && user != null && cachedRow.authUserId === user.id;
  const tenantUserEffective = accessValidationState === 'validated'
    ? tenantUser ?? (cacheBelongsToUser ? rowToTenantUser(cachedRow) : null)
    : null;

  return {
    user,
    tenantUser: tenantUserEffective,
    tenantId: tenantUserEffective?.tenant_id ?? null,
    rol: tenantUserEffective?.rol ?? null,
    plan: tenantUserEffective?.plan ?? null,
    salesAccessGranted: tenantUserEffective?.salesAccessGranted ?? false,
    loading,
    signOut,
    isAuthenticated: !!user,
    refreshSession,
    tenantAccessDeniedReason,
    accessValidationState,
    tenantAccessValidated: accessValidationState === 'validated',
  };
}
