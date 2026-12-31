import { useState, useEffect } from "react";
import { X } from "lucide-react";
import type { Plato, DigitalMenuItem, DishCustomFieldsInput } from "../../hooks/usePublicMenuDishes";
import { DishDigitalFields } from "./DishDigitalFields";

export interface EditDishDialogProps {
  editingPlato: Plato | null;
  customItem?: DigitalMenuItem | null;
  uploadingImage?: boolean;
  onImageUpload?: (file: File) => Promise<string | null>;
  onClose: () => void;
  /** Takes the dish out of the digital menu. */
  onRemove?: () => void | Promise<void>;
  onSubmit: (values: DishCustomFieldsInput) => void | Promise<void>;
}

export function EditDishDialog({
  editingPlato,
  customItem,
  uploadingImage = false,
  onImageUpload,
  onClose,
  onRemove,
  onSubmit,
}: EditDishDialogProps) {
  const [editDisplayName, setEditDisplayName] = useState(
    customItem?.display_name || editingPlato?.nombre || ""
  );
  const [editDescription, setEditDescription] = useState(
    customItem?.description || ""
  );
  const [editImageUrl, setEditImageUrl] = useState(
    customItem?.image_url || ""
  );

  const [confirmingRemove, setConfirmingRemove] = useState(false);

  useEffect(() => {
    setConfirmingRemove(false);
    if (editingPlato) {
      setEditDisplayName(customItem?.display_name || editingPlato.nombre);
      setEditDescription(customItem?.description || "");
      setEditImageUrl(customItem?.image_url || "");
    }
  }, [editingPlato, customItem]);

  const handleSave = () => {
    void onSubmit({
      displayName: editDisplayName,
      description: editDescription,
      imageUrl: editImageUrl,
    });
  };

  if (!editingPlato) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-card rounded-2xl border border-border p-6 max-w-md w-full shadow-2xl flex flex-col gap-5 text-card-foreground">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h3 className="font-['Space_Grotesk'] text-base font-bold text-foreground">
              Personalizar Plato en Web
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Modifica los datos que verán los clientes en el menú digital.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <DishDigitalFields
          displayName={editDisplayName}
          onDisplayNameChange={setEditDisplayName}
          displayNamePlaceholder={editingPlato.nombre}
          description={editDescription}
          onDescriptionChange={setEditDescription}
          imageUrl={editImageUrl}
          uploadingImage={uploadingImage}
          onImageUpload={onImageUpload}
          onImageUrlChange={setEditImageUrl}
        />

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
          {onRemove && (
            <button
              type="button"
              onClick={() => (confirmingRemove ? void onRemove() : setConfirmingRemove(true))}
              className="mr-auto py-2 text-xs font-semibold text-destructive hover:underline cursor-pointer"
            >
              {confirmingRemove ? "Sí, quitarlo (pierde su foto)" : "Quitar del menú digital"}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="py-2 px-3.5 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="py-2 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider hover:opacity-90 transition-opacity cursor-pointer shadow-sm"
          >
            Guardar Personalización
          </button>
        </div>
      </div>
    </div>
  );
}
