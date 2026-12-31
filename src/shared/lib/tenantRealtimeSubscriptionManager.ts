import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';

type RealtimeHandler = (payload: unknown) => void;
export type TenantRealtimeHandlers = Record<string, RealtimeHandler>;
export type RealtimeStatusCallback = (status: string) => void;

interface ChannelEntry {
  /** Null while waiting to reconnect. */
  channel: RealtimeChannel | null;
  consumers: Map<symbol, TenantRealtimeHandlers>;
  statusListeners: Map<symbol, RealtimeStatusCallback>;
  lastStatus: string | null;
  subscribed: Promise<boolean>;
  resolveSubscribed: (ok: boolean) => void;
  retryTimer: ReturnType<typeof setTimeout> | null;
  failures: number;
}

export interface TenantRealtimeRegistration {
  ready: Promise<boolean>;
  release: () => void;
}

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;

export class TenantRealtimeSubscriptionManager {
  private readonly channels = new Map<string, ChannelEntry>();

  constructor(private readonly client: SupabaseClient) {}

  acquire(
    topic: string,
    handlers: TenantRealtimeHandlers,
    onStatusChange?: RealtimeStatusCallback
  ): TenantRealtimeRegistration {
    let entry = this.channels.get(topic);
    if (!entry) {
      let resolveSubscribed!: (ok: boolean) => void;
      const subscribed = new Promise<boolean>((resolve) => {
        resolveSubscribed = resolve;
      });
      entry = {
        channel: null,
        consumers: new Map(),
        statusListeners: new Map(),
        lastStatus: null,
        subscribed,
        resolveSubscribed,
        retryTimer: null,
        failures: 0,
      };
      this.channels.set(topic, entry);
      this.connect(topic, entry);
    }

    const token = Symbol(topic);
    entry.consumers.set(token, handlers);
    if (onStatusChange) {
      entry.statusListeners.set(token, onStatusChange);
      if (entry.lastStatus) {
        try {
          onStatusChange(entry.lastStatus);
        } catch (err) {
          console.error('[TenantRealtimeSubscriptionManager] initial status listener error:', err);
        }
      }
    }

    let released = false;
    return {
      ready: entry.subscribed,
      release: () => {
        if (released) return;
        released = true;
        const current = this.channels.get(topic);
        if (!current) return;
        current.consumers.delete(token);
        current.statusListeners.delete(token);
        if (current.consumers.size === 0) {
          this.channels.delete(topic);
          if (current.retryTimer) clearTimeout(current.retryTimer);
          const channel = current.channel;
          current.channel = null;
          if (channel) void this.client.removeChannel(channel);
        }
      },
    };
  }

  private connect(topic: string, entry: ChannelEntry): void {
    const channel = this.client.channel(topic);
    entry.channel = channel;

    channel.on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
      if (entry.channel !== channel) return;
      for (const handlerMap of entry.consumers.values()) {
        handlerMap['postgres_changes']?.(payload);
        handlerMap['*']?.(payload);
      }
    });

    channel.on('broadcast', { event: '*' }, (payload: any) => {
      if (entry.channel !== channel) return;
      const ev = payload?.event;
      for (const handlerMap of entry.consumers.values()) {
        if (ev && handlerMap[ev]) handlerMap[ev](payload?.payload ?? payload);
        handlerMap['*']?.(payload);
      }
    });

    channel.subscribe((status) => {
      // A channel we already dropped still reports its own closing.
      if (entry.channel !== channel) return;
      entry.lastStatus = status;
      for (const listener of Array.from(entry.statusListeners.values())) {
        try {
          listener(status);
        } catch (err) {
          console.error('[TenantRealtimeSubscriptionManager] status listener error:', err);
        }
      }
      if (status === 'SUBSCRIBED') {
        entry.failures = 0;
        entry.resolveSubscribed(true);
      } else {
        entry.resolveSubscribed(false);
        this.reconnect(topic, entry, channel);
      }
    });
  }

  /** A lost channel is rebuilt with growing waits; before, live updates stayed off until a reload. */
  private reconnect(topic: string, entry: ChannelEntry, lost: RealtimeChannel): void {
    entry.channel = null;
    const wait = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** entry.failures);
    entry.failures++;
    const removed = Promise.resolve(this.client.removeChannel(lost)).catch(() => undefined);
    entry.retryTimer = setTimeout(() => {
      entry.retryTimer = null;
      // Asking for the same topic before the old channel is gone would return the dead one.
      void removed.then(() => {
        if (this.channels.get(topic) === entry && !entry.channel) this.connect(topic, entry);
      });
    }, wait);
  }

  getChannelStatus(topic: string): string | null {
    return this.channels.get(topic)?.lastStatus ?? null;
  }

  broadcast(topic: string, event: string, payload: unknown): void {
    const entry = this.channels.get(topic);
    if (entry?.channel) {
      void entry.channel.send({ type: 'broadcast', event, payload });
    }
  }
}

export const tenantRealtimeSubscriptionManager = new TenantRealtimeSubscriptionManager(supabase);
