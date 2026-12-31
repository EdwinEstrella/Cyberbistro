import { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { supabase } from "../../../shared/lib/supabase";
import { enqueueLocalWrite, getDeviceId } from "../../../shared/lib/localFirst";
import { processDishPhoto } from "../lib/dishPhotoProcessing";
import { uploadDishPhoto } from "../lib/dishPhotoUpload";
import {
  DishPhotoError,
  dishPhotoErrorMessage,
} from "../lib/dishPhotoErrors";

export interface Plato {
  id: number;
  nombre: string;
  precio: number;
  categoria: string;
  disponible: boolean;
  va_a_cocina: boolean;
  is_extra?: boolean;
  sucursal_id?: string | null;
}

export interface DigitalMenuItem {
  id: string;
  tenant_id: string;
  plato_id: number;
  visible: boolean;
  /** Price in the delivery menu; null means the dish is not in it. */
  precio?: number | null;
  display_name?: string | null;
  description?: string | null;
  image_url?: string | null;
  sort_order?: number;
  updated_at?: string;
}

export interface DishCustomFieldsInput {
  displayName?: string | null;
  description?: string | null;
  imageUrl?: string | null;
}

export interface UsePublicMenuDishesParams {
  tenantId: string;
  initialPlatos: Plato[];
  initialMenuItems: DigitalMenuItem[];
}

export function usePublicMenuDishes({
  tenantId,
  initialPlatos,
  initialMenuItems,
}: UsePublicMenuDishesParams) {
  const [platos, setPlatos] = useState<Plato[]>(initialPlatos);
  const [menuItems, setMenuItems] = useState<DigitalMenuItem[]>(initialMenuItems);
  const [dishSearch, setDishSearch] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [copyingDishes, setCopyingDishes] = useState(false);

  useEffect(() => {
    setPlatos(initialPlatos);
  }, [initialPlatos]);

  useEffect(() => {
    setMenuItems(initialMenuItems);
  }, [initialMenuItems]);

  const filteredPlatosList = useMemo(() => {
    return platos.filter((p) => {
      const term = dishSearch.toLowerCase().trim();
      if (!term) return true;
      return (
        p.nombre.toLowerCase().includes(term) ||
        (p.categoria && p.categoria.toLowerCase().includes(term))
      );
    });
  }, [platos, dishSearch]);

  /** Saves changes to one digital dish. Throws when the server did not confirm the write. */
  const saveItem = async (
    platoId: number,
    changes: Partial<Omit<DigitalMenuItem, "id" | "tenant_id" | "plato_id">>
  ) => {
    const existing = menuItems.find((mi) => mi.plato_id === platoId);
    const payload: DigitalMenuItem = {
      id: existing?.id || crypto.randomUUID(),
      tenant_id: tenantId,
      plato_id: platoId,
      visible: existing?.visible ?? true,
      precio: existing?.precio ?? null,
      display_name: existing?.display_name || null,
      description: existing?.description || null,
      image_url: existing?.image_url || null,
      sort_order: existing?.sort_order || 0,
      ...changes,
      updated_at: new Date().toISOString(),
    };

    await enqueueLocalWrite({
      tenantId,
      tableName: "digital_menu_items",
      rowId: payload.id,
      op: existing ? "update" : "insert",
      payload: payload as unknown as Record<string, unknown>,
      deviceId: await getDeviceId(),
    });

    setMenuItems((prev) => [...prev.filter((mi) => mi.plato_id !== platoId), payload]);
  };

  const handleToggleDishVisibility = async (platoId: number, visible: boolean) => {
    if (!tenantId) return;
    try {
      await saveItem(platoId, { visible });
    } catch (err) {
      console.error("Error updating dish visibility:", err);
      toast.error("No se pudo actualizar la visibilidad del plato.");
    }
  };

  /** Changes the delivery price only; the local menu keeps its own. */
  const handleUpdateDishPrice = async (plato: Plato, precio: number): Promise<boolean> => {
    if (!tenantId) return false;
    try {
      await saveItem(plato.id, { precio });
      toast.success(`Precio de "${plato.nombre}" guardado en el menú de envío.`);
      return true;
    } catch (err) {
      console.error("Error updating digital price:", err);
      toast.error("No se pudo guardar el precio.");
      return false;
    }
  };

  const handleUpdateDishCustomFields = async (
    plato: Plato,
    values: DishCustomFieldsInput
  ) => {
    if (!tenantId || !plato) return;
    try {
      await saveItem(plato.id, {
        display_name: values.displayName?.trim() || null,
        description: values.description?.trim() || null,
        image_url: values.imageUrl?.trim() || null,
      });
      toast.success(`Plato "${plato.nombre}" personalizado.`);
    } catch (err) {
      console.error("Error updating plate custom fields:", err);
      toast.error("No se pudo guardar la personalización del plato.");
    }
  };

  /**
   * Copies local dishes to the delivery menu with their current price, keeping photos and descriptions.
   * Prices already set, here or on another screen, are left alone.
   */
  const handleCopyFromLocalMenu = async (dishes: readonly Plato[]): Promise<void> => {
    if (!tenantId || dishes.length === 0) return;
    setCopyingDishes(true);
    try {
      const { data: current, error: readError } = await supabase
        .from("digital_menu_items")
        .select("*")
        .eq("tenant_id", tenantId);
      if (readError) throw readError;
      const saved = new Map(((current ?? []) as DigitalMenuItem[]).map((mi) => [mi.plato_id, mi]));
      const rows = dishes
        .filter((plato) => saved.get(plato.id)?.precio == null)
        .map((plato) => ({
          tenant_id: tenantId,
          plato_id: plato.id,
          visible: saved.get(plato.id)?.visible ?? true,
          precio: plato.precio,
          updated_at: new Date().toISOString(),
        }));

      let added: DigitalMenuItem[] = [];
      if (rows.length > 0) {
        const { data, error } = await supabase
          .from("digital_menu_items")
          .upsert(rows, { onConflict: "tenant_id,plato_id" })
          .select("*");
        if (error) throw error;
        added = (data ?? []) as DigitalMenuItem[];
      }
      for (const item of added) saved.set(item.plato_id, item);
      setMenuItems([...saved.values()]);
      toast.success(
        added.length === 1
          ? "1 plato agregado al menú de envío."
          : `${added.length} platos agregados al menú de envío.`
      );
    } catch (err) {
      console.error("Error copying local dishes:", err);
      toast.error("No se pudieron copiar los platos al menú de envío.");
    } finally {
      setCopyingDishes(false);
    }
  };

  /** Takes a dish out of the delivery menu; its photo and the local menu stay. */
  const handleRemoveDish = async (platoId: number): Promise<void> => {
    if (!tenantId) return;
    try {
      await saveItem(platoId, { precio: null });
      toast.success("Plato quitado del menú de envío.");
    } catch (err) {
      console.error("Error removing delivery dish:", err);
      toast.error("No se pudo quitar el plato del menú de envío.");
    }
  };

  const handleImageUpload = async (file: File, platoId: number): Promise<string | null> => {
    if (!file || !tenantId) return null;

    setUploadingImage(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData?.session?.access_token) {
        toast.error(dishPhotoErrorMessage("missing_token"));
        return null;
      }
      const accessToken = sessionData.session.access_token;

      let processedBlob: Blob;
      try {
        processedBlob = await processDishPhoto(file);
      } catch (err) {
        const code = err instanceof DishPhotoError ? err.code : "unsupported_format";
        toast.error(dishPhotoErrorMessage(code));
        return null;
      }

      try {
        const publicUrl = await uploadDishPhoto({
          blob: processedBlob,
          tenantId,
          platoId,
          accessToken,
        });
        return publicUrl;
      } catch (err) {
        const code = err instanceof DishPhotoError ? err.code : "unknown";
        toast.error(dishPhotoErrorMessage(code));
        return null;
      }
    } catch {
      toast.error(dishPhotoErrorMessage("unknown"));
      return null;
    } finally {
      setUploadingImage(false);
    }
  };

  return {
    platos,
    menuItems,
    dishSearch,
    setDishSearch,
    filteredPlatosList,
    handleToggleDishVisibility,
    handleUpdateDishCustomFields,
    handleUpdateDishPrice,
    handleCopyFromLocalMenu,
    handleRemoveDish,
    copyingDishes,
    uploadingImage,
    handleImageUpload,
  };
}
