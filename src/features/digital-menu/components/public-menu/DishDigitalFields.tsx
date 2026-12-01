import type React from "react";

export interface DishDigitalFieldsProps {
  displayName: string;
  onDisplayNameChange: (value: string) => void;
  displayNamePlaceholder?: string;
  description: string;
  onDescriptionChange: (value: string) => void;
  imageUrl: string;
  uploadingImage?: boolean;
  onImageUpload?: (file: File) => Promise<string | null>;
  onImageUrlChange: (url: string) => void;
}

export function DishDigitalFields({
  displayName,
  onDisplayNameChange,
  displayNamePlaceholder = "",
  description,
  onDescriptionChange,
  imageUrl,
  uploadingImage = false,
  onImageUpload,
  onImageUrlChange,
}: DishDigitalFieldsProps) {
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !onImageUpload) return;
    const file = e.target.files[0];
    const url = await onImageUpload(file);
    if (url) {
      onImageUrlChange(url);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1">
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
          Nombre Público
        </label>
        <input
          type="text"
          value={displayName}
          onChange={(e) => onDisplayNameChange(e.target.value)}
          placeholder={displayNamePlaceholder}
          className="w-full px-3 py-2 rounded-xl bg-muted/60 border border-border text-foreground text-xs focus:outline-none focus:border-primary"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
          Descripción del Plato
        </label>
        <textarea
          rows={3}
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          placeholder="Detalla los ingredientes o modo de preparación..."
          className="w-full px-3 py-2 rounded-xl bg-muted/60 border border-border text-foreground text-xs focus:outline-none focus:border-primary resize-none"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
          Foto del Plato
        </label>
        <div className="flex items-center gap-3">
          {imageUrl && (
            <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-border shadow-sm shrink-0 bg-muted aspect-square">
              <img
                src={imageUrl}
                alt="Vista previa"
                className="w-full h-full object-cover"
              />
            </div>
          )}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
            onChange={handleFileChange}
            disabled={uploadingImage}
            className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-primary/10 file:text-primary hover:file:bg-primary/20 cursor-pointer"
          />
          {uploadingImage && (
            <span className="text-xs text-muted-foreground animate-pulse">Subiendo...</span>
          )}
        </div>
      </div>
    </div>
  );
}
