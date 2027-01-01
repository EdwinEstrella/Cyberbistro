import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { asLinkMenuPayload, LinkDigitalMenu } from "./LinkDigitalMenu";
import { supabase } from "../../../shared/lib/supabase";

vi.mock("react-router", () => ({
  useParams: () => ({ token: "test-token" }),
}));

vi.mock("../../../shared/lib/supabase", () => ({
  supabase: {
    rpc: vi.fn(),
  },
}));

vi.mock("../lib/useOnlineMenuStatus", () => ({
  useOnlineMenuStatus: () => ({
    isOpen: true,
    checking: false,
    checkStatus: vi.fn().mockResolvedValue(true),
  }),
}));

describe("LinkDigitalMenu scroll container", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders root wrapper with fixed viewport height and vertical scroll", () => {
    vi.mocked(supabase.rpc).mockReturnValue(new Promise(() => {}) as any);
    const html = renderToStaticMarkup(<LinkDigitalMenu />);
    const rootClasses = html.match(/^<div class="([^"]+)"/)?.[1] ?? "";

    expect(rootClasses).toContain("h-dvh");
    expect(rootClasses).toContain("overflow-y-auto");
    expect(rootClasses).toContain("overscroll-y-contain");
    expect(rootClasses).not.toContain("min-h-screen");
  });
});

describe("asLinkMenuPayload", () => {
  it("keeps that only authorized employees can order, so the form asks for it", () => {
    expect(asLinkMenuPayload({ available: true, require_roster: true }).require_roster).toBe(true);
    expect(asLinkMenuPayload({ available: true }).require_roster).toBe(false);
  });
});
