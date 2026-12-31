export type DigitalMenuTabId =
  | "resumen"
  | "platos"
  | "horarios"
  | "apariencia"
  | "enlace"
  | "pedidos";

export const DIGITAL_MENU_TABS: ReadonlyArray<{ id: DigitalMenuTabId; label: string }> = [
  { id: "resumen", label: "Resumen" },
  { id: "platos", label: "Fotos y visibilidad" },
  { id: "horarios", label: "Horarios" },
  { id: "apariencia", label: "Apariencia" },
  { id: "enlace", label: "Enlace y QR" },
  { id: "pedidos", label: "Pedidos online" },
];

export function resolveDigitalMenuTab(rawTab: string | null): DigitalMenuTabId {
  return DIGITAL_MENU_TABS.find((tab) => tab.id === rawTab)?.id ?? "resumen";
}
