import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { TenantRealtimeSubscriptionManager } from "./tenantRealtimeSubscriptionManager";

describe("TenantRealtimeSubscriptionManager", () => {
  function createMockClient() {
    let subscribeCb: ((status: string) => void) | null = null;
    const channelMock: any = {
      on: vi.fn().mockImplementation(() => channelMock),
      subscribe: vi.fn((cb: (status: string) => void) => {
        subscribeCb = cb;
        return channelMock;
      }),
      send: vi.fn(),
    };

    const clientMock = {
      channel: vi.fn(() => channelMock),
      removeChannel: vi.fn().mockResolvedValue(true),
    };

    return {
      client: clientMock as any,
      channelMock,
      triggerStatus: (status: string) => subscribeCb?.(status),
    };
  }

  it("notifies status listeners when channel status changes", () => {
    const { client, triggerStatus } = createMockClient();
    const manager = new TenantRealtimeSubscriptionManager(client);

    const statusUpdates: string[] = [];
    const reg = manager.acquire("test-topic", {}, (status) => {
      statusUpdates.push(status);
    });

    expect(statusUpdates).toEqual([]);
    expect(manager.getChannelStatus("test-topic")).toBeNull();

    triggerStatus("SUBSCRIBED");
    expect(statusUpdates).toEqual(["SUBSCRIBED"]);
    expect(manager.getChannelStatus("test-topic")).toBe("SUBSCRIBED");

    // Second consumer gets initial status immediately
    const secondUpdates: string[] = [];
    const reg2 = manager.acquire("test-topic", {}, (status) => {
      secondUpdates.push(status);
    });
    expect(secondUpdates).toEqual(["SUBSCRIBED"]);

    reg.release();
    reg2.release();
  });

  it("removes status listener on release", () => {
    const { client, triggerStatus } = createMockClient();
    const manager = new TenantRealtimeSubscriptionManager(client);

    const statusUpdates: string[] = [];
    const reg = manager.acquire("test-topic-2", {}, (status) => {
      statusUpdates.push(status);
    });

    reg.release();
    triggerStatus("SUBSCRIBED");
    expect(statusUpdates).toEqual([]);
  });

  describe("lost connection", () => {
    function createClient() {
      const channels: { emit: (status: string) => void; change: (payload: unknown) => void }[] = [];
      const removeChannel = vi.fn().mockResolvedValue("ok");
      const channel = vi.fn(() => {
        const handlers: Record<string, (payload: unknown) => void> = {};
        let onStatus: (status: string) => void = () => {};
        const mock: any = {
          on: (kind: string, _filter: unknown, cb: (payload: unknown) => void) => ((handlers[kind] = cb), mock),
          subscribe: (cb: (status: string) => void) => ((onStatus = cb), mock),
        };
        channels.push({ emit: (status) => onStatus(status), change: (payload) => handlers.postgres_changes(payload) });
        return mock;
      });
      return { client: { channel, removeChannel } as any, channels, removeChannel };
    }

    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("rebuilds the channel and keeps delivering to the same screens", async () => {
      const { client, channels } = createClient();
      const manager = new TenantRealtimeSubscriptionManager(client);
      const onChange = vi.fn();
      const statuses: string[] = [];
      manager.acquire("t", { postgres_changes: onChange }, (status) => statuses.push(status));
      channels[0].emit("SUBSCRIBED");
      channels[0].emit("CHANNEL_ERROR");
      channels[0].emit("CLOSED");
      await vi.advanceTimersByTimeAsync(1000);
      expect(channels).toHaveLength(2);
      channels[1].emit("SUBSCRIBED");
      channels[0].change({ table: "old" });
      channels[1].change({ table: "consumos" });
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(statuses).toEqual(["SUBSCRIBED", "CHANNEL_ERROR", "SUBSCRIBED"]);
    });

    it("waits longer after each failure and stops once nobody listens", async () => {
      const { client, channels } = createClient();
      const manager = new TenantRealtimeSubscriptionManager(client);
      const registration = manager.acquire("t", {});
      channels[0].emit("TIMED_OUT");
      await vi.advanceTimersByTimeAsync(1000);
      channels[1].emit("TIMED_OUT");
      await vi.advanceTimersByTimeAsync(1000);
      expect(channels).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1000);
      expect(channels).toHaveLength(3);
      channels[2].emit("TIMED_OUT");
      registration.release();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(channels).toHaveLength(3);
    });
  });
});
