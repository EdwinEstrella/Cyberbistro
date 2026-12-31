import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
// @ts-ignore react-dom types are not installed in devDependencies
import { flushSync } from "react-dom";
import { supabase } from "../../../shared/lib/supabase";
import { setupFakeDom } from "../test-utils/fakeDom";
import { useOnlineMenuStatus } from "./useOnlineMenuStatus";

vi.mock("../../../shared/lib/supabase", () => ({ supabase: { rpc: vi.fn() } }));

type Status = ReturnType<typeof useOnlineMenuStatus>;

function Harness({ onRender }: { onRender: (status: Status) => void }) {
  const status = useOnlineMenuStatus({ slug: "demo" });
  useEffect(() => {
    onRender(status);
  });
  return null;
}

describe("useOnlineMenuStatus", () => {
  beforeEach(() => vi.mocked(supabase.rpc).mockReset());

  it("only says closed when the server says so, not when the check fails", async () => {
    const env = setupFakeDom();
    Object.assign(window, { setInterval: vi.fn(), clearInterval: vi.fn() });
    let status!: Status;
    try {
      flushSync(() => env.root.render(<Harness onRender={(next) => (status = next)} />));
      const check = async (answer: () => Promise<unknown>) => {
        vi.mocked(supabase.rpc).mockImplementationOnce(answer as never);
        await status.checkStatus();
        await new Promise((resolve) => setTimeout(resolve, 0));
        return status.isOpen;
      };
      const noSignal = async () => ({ data: null, error: { message: "Failed to fetch" } });

      expect(await check(noSignal)).toBe(null);
      expect(await check(async () => ({ data: { open: true }, error: null }))).toBe(true);
      expect(await check(noSignal)).toBe(true);
      expect(await check(() => Promise.reject(new Error("offline")))).toBe(true);
      expect(await check(async () => ({ data: { open: false }, error: null }))).toBe(false);
      expect(await check(noSignal)).toBe(false);
    } finally {
      env.cleanup();
    }
  });
});
