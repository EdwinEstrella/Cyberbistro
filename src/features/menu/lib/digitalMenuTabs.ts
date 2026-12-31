export type DigitalMenuTabId =
  | "resumen"
  | "envio"
  | "platos"
  | "horarios"
  | "apariencia"
  | "enlace"
  | "pedidos";

export const DIGITAL_MENU_TABS: ReadonlyArray<{ id: DigitalMenuTabId; label: string }> = [
  { id: "resumen", label: "Resumen" },
  { id: "envio", label: "Envío" },
  { id: "platos", label: "Platos y precios" },
  { id: "horarios", label: "Horarios" },
  { id: "apariencia", label: "Apariencia" },
  { id: "enlace", label: "Enlace y QR" },
  { id: "pedidos", label: "Pedidos online" },
];

export function resolveDigitalMenuTab(rawTab: string | null): DigitalMenuTabId {
  return DIGITAL_MENU_TABS.find((tab) => tab.id === rawTab)?.id ?? "resumen";
}
