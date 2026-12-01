import { useEffect, useState } from "react";
import { ArrowLeft, Calendar, ExternalLink, Sparkles, Trash2, UtensilsCrossed, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";
import { DishDigitalFields } from "../../digital-menu/components/public-menu/DishDigitalFields";
import type {
  DigitalMenuItem,
  DishCustomFieldsInput,
} from "../../digital-menu/hooks/usePublicMenuDishes";
import type { CatalogPlato, DishEditorMode, DishFormState } from "../hooks/useDishCatalog";

export type DishEditorTab = "detalles" | "opciones" | "receta" | "disponibilidad";

const DISH_EDITOR_TABS: ReadonlyArray<{ id: DishEditorTab; label: string }> = [
  { id: "detalles", label: "Detalles" },
  { id: "opciones", label: "Opciones" },
  { id: "receta", label: "Receta" },
  { id: "disponibilidad", label: "Disponibilidad" },
];

export interface DishEditorProps {
  mode: DishEditorMode;
  selected: CatalogPlato | null;
  form: DishFormState;
  onFormChange: (updater: (prev: DishFormState) => DishFormState) => void;
  categoryOptions: string[];
  currencySymbol: string;
  saving: boolean;
  error: string;
  onSave: () => Promise<CatalogPlato | null>;
  onRequestDelete: (plato: CatalogPlato) => void;
  onClose: () => void;
  onBackToDishes?: () => void;
  // Optional digital-menu fields reuse
  canUseDigitalMenu: boolean;
  customItem?: DigitalMenuItem | null;
  uploadingImage?: boolean;
  onImageUpload?: (file: File, platoId: number) => Promise<string | null>;
  onSaveDigitalCustomFields?: (plato: CatalogPlato, values: DishCustomFieldsInput) => Promise<void>;
  onToggleDigitalVisibility?: (platoId: number, visible: boolean) => Promise<void>;
  assignedMenuId?: string | null;
  onOpenHorariosTab?: () => void;
  onNavigateToMenuEditor?: (menuId: string) => void;
}

export function DishEditor({
  mode,
  selected,
  form,
  onFormChange,
  categoryOptions,
  currencySymbol,
  saving,
  error,
  onSave,
  onRequestDelete,
  onClose,
  onBackToDishes,
  canUseDigitalMenu,
  customItem,
  uploadingImage = false,
  onImageUpload,
  onSaveDigitalCustomFields,
  onToggleDigitalVisibility,
  assignedMenuId,
  onOpenHorariosTab,
  onNavigateToMenuEditor,
}: DishEditorProps) {
  const [innerTab, setInnerTab] = useState<DishEditorTab>("detalles");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [savingCustom, setSavingCustom] = useState(false);

  useEffect(() => {
    setInnerTab("detalles");
  }, [selected?.id, mode]);

  useEffect(() => {
    if (selected) {
      setDisplayName(customItem?.display_name || selected.nombre);
      setDescription(customItem?.description || "");
      setImageUrl(customItem?.image_url || "");
    } else {
      setDisplayName("");
      setDescription("");
      setImageUrl("");
    }
  }, [selected, customItem]);

  if (mode === null) {
    return (
      <aside
        aria-label="Editor del plato"
        className="rounded-2xl border border-border bg-card p-6 shadow-sm flex flex-col items-center justify-center text-center gap-3 min-h-[320px]"
      >
        <div className="size-11 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
          <UtensilsCrossed className="size-5" />
        </div>
        <div className="space-y-1">
          <h3 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
            Selecciona un plato
          </h3>
          <p className="text-xs text-muted-foreground max-w-[260px]">
            Elige un plato de la lista para editar sus detalles o crea uno nuevo.
          </p>
        </div>
      </aside>
    );
  }

  const categorySelectItems = Array.from(
    new Set([...categoryOptions, form.categoria, form.is_extra ? "Extras" : ""])
  ).filter(Boolean);

  const handleSaveCustomFields = async () => {
    if (!selected || !onSaveDigitalCustomFields) return;
    setSavingCustom(true);
    try {
      await onSaveDigitalCustomFields(selected, {
        displayName,
        description,
        imageUrl,
      });
    } finally {
      setSavingCustom(false);
    }
  };

  const isDigitalVisible = customItem ? customItem.visible : form.disponible;

  return (
    <aside
      aria-label="Editor del plato"
      className="rounded-2xl border border-border bg-card p-4 shadow-sm flex flex-col gap-4 h-full overflow-y-auto"
    >
      {/* Mobile back + Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          {onBackToDishes && (
            <button
              type="button"
              onClick={onBackToDishes}
              className="lg:hidden p-1.5 rounded-lg border border-border text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label="Volver a platos"
            >
              <ArrowLeft className="size-4" />
            </button>
          )}
          <div className="min-w-0">
            <h3 className="font-['Space_Grotesk'] text-base font-bold text-foreground truncate">
              {mode === "add" ? "Nuevo plato" : selected?.nombre || "Editar plato"}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              {mode === "add" ? "Completa los datos del nuevo plato" : "Edita el plato y su configuración"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar editor"
          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Inner Tabs: Detalles | Opciones | Receta | Disponibilidad */}
      <div
        role="tablist"
        aria-label="Secciones del plato"
        className="flex items-center gap-1 rounded-xl bg-muted/60 p-1 overflow-x-auto"
      >
        {DISH_EDITOR_TABS.map((tab) => {
          const isActive = innerTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setInnerTab(tab.id)}
              className={`flex-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                isActive
                  ? "bg-card text-foreground shadow-sm border border-border"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
          {error}
        </div>
      )}

      {/* Tab Content */}
      {innerTab === "detalles" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="dish-name"
              className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider"
            >
              Nombre
            </label>
            <input
              id="dish-name"
              type="text"
              value={form.nombre}
              onChange={(e) => onFormChange((f) => ({ ...f, nombre: e.target.value }))}
              placeholder="Nombre del plato"
              className="w-full px-3 py-2 rounded-xl bg-muted/60 border border-border text-foreground text-xs focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="dish-price"
                className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider"
              >
                {`Precio (${currencySymbol})`}
              </label>
              <input
                id="dish-price"
                type="number"
                step="0.01"
                value={form.precio}
                onChange={(e) => onFormChange((f) => ({ ...f, precio: e.target.value }))}
                placeholder="0.00"
                className="w-full px-3 py-2 rounded-xl bg-muted/60 border border-border text-foreground text-xs focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                Categoría
              </label>
              <Select
                value={form.categoria}
                onValueChange={(val) => onFormChange((f) => ({ ...f, categoria: val }))}
              >
                <SelectTrigger className="w-full rounded-xl text-xs h-[34px]">
                  <SelectValue placeholder="Seleccionar categoría" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {categorySelectItems.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 px-3 py-2.5">
            <div>
              <div className="text-xs font-semibold text-foreground">Disponible</div>
              <div className="text-[11px] text-muted-foreground">
                Visible para venta en POS y pedidos
              </div>
            </div>
            <button
              type="button"
              onClick={() => onFormChange((f) => ({ ...f, disponible: !f.disponible }))}
              className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase cursor-pointer border transition-colors ${
                form.disponible
                  ? "bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400"
                  : "bg-muted border-border text-muted-foreground"
              }`}
            >
              {form.disponible ? "Sí" : "No"}
            </button>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 px-3 py-2.5">
            <div>
              <div className="text-xs font-semibold text-foreground">Cocina</div>
              <div className="text-[11px] text-muted-foreground">
                ¿Pasa por pedido de cocina?
              </div>
            </div>
            <button
              type="button"
              onClick={() => onFormChange((f) => ({ ...f, va_a_cocina: !f.va_a_cocina }))}
              className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase cursor-pointer border transition-colors ${
                form.va_a_cocina
                  ? "bg-primary/10 border-primary/30 text-primary"
                  : "bg-muted border-border text-muted-foreground"
              }`}
            >
              {form.va_a_cocina ? "Sí" : "No"}
            </button>
          </div>

          <label className="flex items-center gap-3 rounded-xl border border-border bg-muted/20 px-3 py-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.is_extra}
              onChange={(e) => {
                const checked = e.target.checked;
                onFormChange((f) => ({
                  ...f,
                  is_extra: checked,
                  categoria:
                    checked && (!f.categoria || f.categoria.trim() === "")
                      ? "Extras"
                      : f.categoria,
                }));
              }}
              className="size-4 rounded accent-primary"
            />
            <div className="flex flex-col">
              <span className="text-xs font-semibold text-foreground">
                Es un extra (se agrega a otros platos)
              </span>
              <span className="text-[11px] text-muted-foreground">
                Disponible como adición en links con extras
              </span>
            </div>
          </label>

          {/* Reuse digital-menu customization fields when editing an existing dish */}
          {mode === "edit" && selected && canUseDigitalMenu && onSaveDigitalCustomFields && (
            <div className="rounded-xl border border-border bg-muted/20 p-3 flex flex-col gap-3">
              <div className="flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-primary" />
                <span className="font-['Space_Grotesk'] text-xs font-bold text-foreground">
                  Personalización en menú digital
                </span>
              </div>
              <DishDigitalFields
                displayName={displayName}
                onDisplayNameChange={setDisplayName}
                displayNamePlaceholder={selected.nombre}
                description={description}
                onDescriptionChange={setDescription}
                imageUrl={imageUrl}
                uploadingImage={uploadingImage}
                onImageUpload={
                  onImageUpload ? (file) => onImageUpload(file, selected.id) : undefined
                }
                onImageUrlChange={setImageUrl}
              />
              <button
                type="button"
                disabled={savingCustom || uploadingImage}
                onClick={() => void handleSaveCustomFields()}
                className="w-full rounded-xl border border-border bg-card hover:bg-muted px-3 py-2 text-xs font-bold text-foreground cursor-pointer disabled:opacity-50 transition-colors"
              >
                {savingCustom ? "Guardando personalización..." : "Guardar personalización web"}
              </button>
            </div>
          )}

          <div className="flex flex-col gap-2 pt-2 border-t border-border">
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSave()}
              className="w-full rounded-xl bg-primary py-2.5 font-['Space_Grotesk'] text-xs font-bold uppercase tracking-wider text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Guardando..." : "Guardar Plato"}
            </button>
            {mode === "edit" && selected && (
              <button
                type="button"
                onClick={() => onRequestDelete(selected)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-destructive/20 bg-destructive/10 py-2.5 text-xs font-bold uppercase tracking-wider text-destructive hover:bg-destructive/20 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>Eliminar Plato</span>
              </button>
            )}
          </div>
        </div>
      )}

      {innerTab === "opciones" && (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center flex flex-col items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
            Próximamente
          </span>
          <h4 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
            Grupos de opciones del plato
          </h4>
          <p className="text-xs text-muted-foreground max-w-[280px]">
            Aquí podrás asignar grupos reutilizables (como término de carne, acompañantes o adicionales) a este plato.
          </p>
        </div>
      )}

      {innerTab === "receta" && (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center flex flex-col items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
            Próximamente
          </span>
          <h4 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
            Receta e inventario
          </h4>
          <p className="text-xs text-muted-foreground max-w-[280px]">
            Aquí podrás vincular los insumos de inventario que se descuentan al vender este plato.
          </p>
        </div>
      )}

      {innerTab === "disponibilidad" && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 p-3.5">
            <div>
              <div className="text-xs font-semibold text-foreground">Estado general</div>
              <div className="text-[11px] text-muted-foreground">
                Controla si el plato está disponible en el catálogo
              </div>
            </div>
            <button
              type="button"
              onClick={() => onFormChange((f) => ({ ...f, disponible: !f.disponible }))}
              className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase cursor-pointer border ${
                form.disponible
                  ? "bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400"
                  : "bg-muted border-border text-muted-foreground"
              }`}
            >
              {form.disponible ? "Disponible" : "No disponible"}
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="w-full rounded-xl bg-primary py-2.5 font-['Space_Grotesk'] text-xs font-bold uppercase tracking-wider text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Guardando..." : "Guardar disponibilidad"}
          </button>

          {mode === "edit" && selected && canUseDigitalMenu && onToggleDigitalVisibility && (
            <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 p-3.5">
              <div>
                <div className="text-xs font-semibold text-foreground">Visible en menú web</div>
                <div className="text-[11px] text-muted-foreground">
                  Muestra u oculta el plato en la carta pública tradicional
                </div>
              </div>
              <input
                type="checkbox"
                checked={isDigitalVisible}
                onChange={(e) => void onToggleDigitalVisibility(selected.id, e.target.checked)}
                aria-label="Visible en menú web"
                className="size-4 rounded accent-primary cursor-pointer"
              />
            </div>
          )}

          {canUseDigitalMenu && (
            <div className="rounded-xl border border-border bg-muted/20 p-3.5 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Calendar className="size-3.5 text-primary" />
                <span>Agotado hoy (menú digital)</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Para marcar un plato como agotado solo por el servicio de hoy en el menú programado, abre el editor de calendario.
              </p>
              {assignedMenuId && onNavigateToMenuEditor ? (
                <button
                  type="button"
                  onClick={() => onNavigateToMenuEditor(assignedMenuId)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                >
                  <ExternalLink className="size-3.5" />
                  <span>Ir a Agotado hoy</span>
                </button>
              ) : (
                onOpenHorariosTab && (
                  <button
                    type="button"
                    onClick={onOpenHorariosTab}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    <Calendar className="size-3.5" />
                    <span>Configurar en Horarios</span>
                  </button>
                )
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
