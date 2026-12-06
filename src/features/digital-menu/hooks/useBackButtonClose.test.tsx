import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
// @ts-ignore react-dom types are not installed in devDependencies
import { flushSync } from "react-dom";
import { useBackButtonClose } from "./useBackButtonClose";
import { setupFakeDom, type FakeDomEnvironment } from "../test-utils/fakeDom";

function HookHarness({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  useBackButtonClose(isOpen, onClose);
  return null;
}

describe("useBackButtonClose", () => {
  let env: FakeDomEnvironment;
  let currentState: unknown;
  let pushStateSpy: ReturnType<typeof vi.fn>;
  let backSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    env = setupFakeDom();
    currentState = null;

    pushStateSpy = vi.fn((state: unknown) => {
      currentState = state;
    });

    backSpy = vi.fn(() => {
      currentState = null;
      (global as any).window.dispatchEvent({ type: "popstate", state: null });
    });

    (global as any).window.history = {
      get state() {
        return currentState;
      },
      pushState: pushStateSpy,
      back: backSpy,
    };
  });

  afterEach(() => {
    env.cleanup();
  });

  it("does not push history state when closed", () => {
    const onClose = vi.fn();
    flushSync(() => {
      env.root.render(<HookHarness isOpen={false} onClose={onClose} />);
    });

    expect(pushStateSpy).not.toHaveBeenCalled();
    expect(backSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("pushes { dishDetail: true } on open without changing the URL", () => {
    const onClose = vi.fn();
    flushSync(() => {
      env.root.render(<HookHarness isOpen={true} onClose={onClose} />);
    });

    expect(pushStateSpy).toHaveBeenCalledTimes(1);
    expect(pushStateSpy).toHaveBeenCalledWith({ dishDetail: true }, "");
  });

  it("calls onClose on popstate and does not call history.back() again when closing", () => {
    const onClose = vi.fn(() => {
      flushSync(() => {
        env.root.render(<HookHarness isOpen={false} onClose={onClose} />);
      });
    });

    flushSync(() => {
      env.root.render(<HookHarness isOpen={true} onClose={onClose} />);
    });

    currentState = null;
    (global as any).window.dispatchEvent({ type: "popstate", state: null });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(backSpy).not.toHaveBeenCalled();
  });

  it("calls history.back() on programmatic close without triggering double onClose", () => {
    const onClose = vi.fn();

    flushSync(() => {
      env.root.render(<HookHarness isOpen={true} onClose={onClose} />);
    });

    expect(currentState).toEqual({ dishDetail: true });

    flushSync(() => {
      env.root.render(<HookHarness isOpen={false} onClose={onClose} />);
    });

    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not call history.back() if another history entry is on top", () => {
    const onClose = vi.fn();

    flushSync(() => {
      env.root.render(<HookHarness isOpen={true} onClose={onClose} />);
    });

    currentState = { otherEntry: true };

    flushSync(() => {
      env.root.render(<HookHarness isOpen={false} onClose={onClose} />);
    });

    expect(backSpy).not.toHaveBeenCalled();
  });
});
