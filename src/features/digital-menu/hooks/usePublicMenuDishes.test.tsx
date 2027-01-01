import { describe, it, expect, vi, beforeEach } from "vitest";
import { useEffect } from "react";
// @ts-ignore react-dom types are not installed in devDependencies
import { flushSync } from "react-dom";
import { usePublicMenuDishes, type DigitalMenuItem, type Plato } from "./usePublicMenuDishes";
import { setupFakeDom } from "../test-utils/fakeDom";
import { toast } from "sonner";
import { supabase } from "../../../shared/lib/supabase";
import { enqueueLocalWrite } from "../../../shared/lib/localFirst";
import * as photoProcessing from "../lib/dishPhotoProcessing";
import * as photoUpload from "../lib/dishPhotoUpload";
import * as photoErrors from "../lib/dishPhotoErrors";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../../shared/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
    },
    from: vi.fn(),
  },
}));

vi.mock("../lib/dishPhotoProcessing", () => ({
  processDishPhoto: vi.fn(),
}));

vi.mock("../lib/dishPhotoUpload", () => ({
  uploadDishPhoto: vi.fn(),
}));

vi.mock("../lib/dishPhotoErrors", () => ({
  DishPhotoError: class DishPhotoError extends Error {
    code: string;
    constructor(code: string, message?: string) {
      super(message || code);
      this.name = "DishPhotoError";
      this.code = code;
    }
  },
  dishPhotoErrorMessage: (code: string) => `Message for ${code}`,
}));

vi.mock("../../../shared/lib/localFirst", () => ({
  enqueueLocalWrite: vi.fn().mockResolvedValue(undefined),
  getDeviceId: vi.fn().mockResolvedValue("device-1"),
}));

interface TestHarnessProps {
  tenantId: string;
  onReady: (hook: ReturnType<typeof usePublicMenuDishes>) => void;
  platos?: Plato[];
  items?: DigitalMenuItem[];
}

const NO_PLATOS: Plato[] = [];
const NO_ITEMS: DigitalMenuItem[] = [];

function TestHarness({ tenantId, onReady, platos = NO_PLATOS, items = NO_ITEMS }: TestHarnessProps) {
  const hook = usePublicMenuDishes({
    tenantId,
    initialPlatos: platos,
    initialMenuItems: items,
  });

  useEffect(() => {
    onReady(hook);
  });

  return <div>{hook.uploadingImage ? "uploading" : "idle"}</div>;
}

describe("usePublicMenuDishes handleImageUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null if file or tenantId is missing", async () => {
    const env = setupFakeDom();
    try {
      let hookResult: ReturnType<typeof usePublicMenuDishes> | null = null;
      flushSync(() => {
        env.root.render(
          <TestHarness
            tenantId=""
            onReady={(h) => {
              hookResult = h;
            }}
          />
        );
      });

      const res = await hookResult!.handleImageUpload(
        new File(["data"], "test.png", { type: "image/png" }),
        42
      );
      expect(res).toBeNull();
    } finally {
      env.cleanup();
    }
  });

  it("handles missing auth session token with error toast", async () => {
    const env = setupFakeDom();
    try {
      vi.mocked(supabase.auth.getSession).mockResolvedValue({
        data: { session: null },
        error: null,
      } as any);

      let hookResult: ReturnType<typeof usePublicMenuDishes> | null = null;
      flushSync(() => {
        env.root.render(
          <TestHarness
            tenantId="tenant-123"
            onReady={(h) => {
              hookResult = h;
            }}
          />
        );
      });

      const res = await hookResult!.handleImageUpload(
        new File(["data"], "test.png", { type: "image/png" }),
        42
      );
      expect(res).toBeNull();
      expect(toast.error).toHaveBeenCalledWith("Message for missing_token");
    } finally {
      env.cleanup();
    }
  });

  it("processes photo, uploads, and returns public URL on success", async () => {
    const env = setupFakeDom();
    try {
      vi.mocked(supabase.auth.getSession).mockResolvedValue({
        data: {
          session: {
            access_token: "jwt-token-456",
          },
        },
        error: null,
      } as any);

      const fakeBlob = new Blob(["webp-bytes"], { type: "image/webp" });
      vi.mocked(photoProcessing.processDishPhoto).mockResolvedValue(fakeBlob);
      vi.mocked(photoUpload.uploadDishPhoto).mockResolvedValue(
        "https://fotos.azokia.com/tenant-123/42-123.webp"
      );

      let hookResult: ReturnType<typeof usePublicMenuDishes> | null = null;
      flushSync(() => {
        env.root.render(
          <TestHarness
            tenantId="tenant-123"
            onReady={(h) => {
              hookResult = h;
            }}
          />
        );
      });

      const inputFile = new File(["data"], "dish.jpg", { type: "image/jpeg" });
      const url = await hookResult!.handleImageUpload(inputFile, 42);

      expect(url).toBe("https://fotos.azokia.com/tenant-123/42-123.webp");
      expect(photoProcessing.processDishPhoto).toHaveBeenCalledWith(inputFile);
      expect(photoUpload.uploadDishPhoto).toHaveBeenCalledWith({
        blob: fakeBlob,
        tenantId: "tenant-123",
        platoId: 42,
        accessToken: "jwt-token-456",
      });
      expect(toast.error).not.toHaveBeenCalled();
    } finally {
      env.cleanup();
    }
  });

  it("handles photo processing error with toast", async () => {
    const env = setupFakeDom();
    try {
      vi.mocked(supabase.auth.getSession).mockResolvedValue({
        data: {
          session: {
            access_token: "jwt-token-456",
          },
        },
        error: null,
      } as any);

      vi.mocked(photoProcessing.processDishPhoto).mockRejectedValue(
        new photoErrors.DishPhotoError("unsupported_format")
      );

      let hookResult: ReturnType<typeof usePublicMenuDishes> | null = null;
      flushSync(() => {
        env.root.render(
          <TestHarness
            tenantId="tenant-123"
            onReady={(h) => {
              hookResult = h;
            }}
          />
        );
      });

      const inputFile = new File(["data"], "dish.heic", { type: "image/heic" });
      const url = await hookResult!.handleImageUpload(inputFile, 42);

      expect(url).toBeNull();
      expect(toast.error).toHaveBeenCalledWith("Message for unsupported_format");
    } finally {
      env.cleanup();
    }
  });

  it("handles upload error with toast", async () => {
    const env = setupFakeDom();
    try {
      vi.mocked(supabase.auth.getSession).mockResolvedValue({
        data: {
          session: {
            access_token: "jwt-token-456",
          },
        },
        error: null,
      } as any);

      const fakeBlob = new Blob(["webp-bytes"], { type: "image/webp" });
      vi.mocked(photoProcessing.processDishPhoto).mockResolvedValue(fakeBlob);
      vi.mocked(photoUpload.uploadDishPhoto).mockRejectedValue(
        new photoErrors.DishPhotoError("forbidden")
      );

      let hookResult: ReturnType<typeof usePublicMenuDishes> | null = null;
      flushSync(() => {
        env.root.render(
          <TestHarness
            tenantId="tenant-123"
            onReady={(h) => {
              hookResult = h;
            }}
          />
        );
      });

      const inputFile = new File(["data"], "dish.png", { type: "image/png" });
      const url = await hookResult!.handleImageUpload(inputFile, 42);

      expect(url).toBeNull();
      expect(toast.error).toHaveBeenCalledWith("Message for forbidden");
    } finally {
      env.cleanup();
    }
  });
});

describe("usePublicMenuDishes own prices", () => {
  const platos: Plato[] = [
    { id: 1, nombre: "Costillas", precio: 250, categoria: "Comidas", disponible: true, va_a_cocina: true },
    { id: 2, nombre: "Agua", precio: 50, categoria: "Bebidas", disponible: false, va_a_cocina: false },
  ];
  const items: DigitalMenuItem[] = [
    { id: "i-1", tenant_id: "t", plato_id: 1, visible: true, precio: 275, image_url: "https://x/1.webp" },
  ];

  const mount = () => {
    const env = setupFakeDom();
    const current: { hook: ReturnType<typeof usePublicMenuDishes> | null } = { hook: null };
    flushSync(() => {
      env.root.render(
        <TestHarness tenantId="t" platos={platos} items={items} onReady={(h) => { current.hook = h; }} />
      );
    });
    return { env, hook: current.hook! };
  };

  beforeEach(() => vi.clearAllMocks());

  it("saves the price only in the digital menu and keeps the photo", async () => {
    const { env, hook } = mount();
    try {
      expect(await hook.handleUpdateDishPrice(platos[0], 300)).toBe(true);
      const write = vi.mocked(enqueueLocalWrite).mock.calls[0][0];
      expect(write).toMatchObject({ tableName: "digital_menu_items", rowId: "i-1", op: "update" });
      expect(write.payload).toMatchObject({ precio: 300, image_url: "https://x/1.webp" });
      expect(enqueueLocalWrite).toHaveBeenCalledTimes(1);
    } finally {
      env.cleanup();
    }
  });

  it("reports a price that was not saved", async () => {
    const { env, hook } = mount();
    try {
      vi.mocked(enqueueLocalWrite).mockRejectedValueOnce(new Error("sin red"));
      expect(await hook.handleUpdateDishPrice(platos[0], 300)).toBe(false);
      expect(toast.error).toHaveBeenCalledWith("No se pudo guardar el precio.");
    } finally {
      env.cleanup();
    }
  });

  it("copies only the missing local dishes with their current price", async () => {
    const { env, hook } = mount();
    try {
      const upsert = vi.fn().mockReturnValue({ select: vi.fn().mockResolvedValue({ data: [], error: null }) });
      // Another screen already gave dish 2 a photo and hid it, without a delivery price.
      const saved = [...items, { id: "i-2", tenant_id: "t", plato_id: 2, visible: false, precio: null }];
      const select = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ data: saved, error: null }) });
      vi.mocked(supabase.from).mockReturnValue({ upsert, select } as never);
      await hook.handleCopyFromLocalMenu(platos);
      expect(upsert.mock.calls[0][0]).toEqual([
        { tenant_id: "t", plato_id: 2, visible: false, precio: 50, updated_at: expect.any(String) },
      ]);
      expect(upsert.mock.calls[0][1]).toEqual({ onConflict: "tenant_id,plato_id" });
    } finally {
      env.cleanup();
    }
  });

  it("says when the dishes could not be copied", async () => {
    const { env, hook } = mount();
    try {
      const select = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ data: null, error: { message: "sin red" } }) });
      vi.mocked(supabase.from).mockReturnValue({ select } as never);
      expect(await hook.handleCopyFromLocalMenu(platos)).toBe(false);
    } finally {
      env.cleanup();
    }
  });

  it("keeps the photo of a dish taken out of the delivery menu", async () => {
    const { env, hook } = mount();
    try {
      await hook.handleRemoveDish(1);
      expect(vi.mocked(enqueueLocalWrite).mock.calls[0][0]).toMatchObject({
        op: "update",
        payload: { precio: null, image_url: "https://x/1.webp" },
      });
    } finally {
      env.cleanup();
    }
  });

  it("a photo alone does not add a dish to the delivery menu", async () => {
    const { env, hook } = mount();
    try {
      await hook.handleUpdateDishCustomFields(platos[1], { imageUrl: "https://x/2.webp" });
      expect(vi.mocked(enqueueLocalWrite).mock.calls[0][0].payload).toMatchObject({ precio: null });
    } finally {
      env.cleanup();
    }
  });
});
