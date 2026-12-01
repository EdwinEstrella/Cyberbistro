const PAYMENT_METHOD_LABELS: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  digital: "Digital",
  fiado: "A crédito",
  credito: "A crédito",
  "crédito": "A crédito",
};

/**
 * Formats a stored payment method identifier into its user-facing Spanish label.
 */
export function formatPaymentMethodLabel(method: string | null | undefined): string {
  const trimmed = String(method ?? "").trim();
  if (!trimmed) return "";

  const mapped = PAYMENT_METHOD_LABELS[trimmed.toLowerCase()];
  if (mapped) return mapped;

  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}
