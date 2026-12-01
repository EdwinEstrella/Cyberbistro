# invoice-modal-client-pdf

## Objective
Show client metadata (`cliente_nombre`, `cliente_rnc`, `ncf`) in the Facturación invoice detail modal and allow downloading a DGII printed-representation PDF ("Descargar PDF") for accepted e-CF invoices.

## Problem
In `src/features/billing/components/Billing.tsx` (`<Dialog open={invoiceModal !== null}>`), the invoice detail modal does not display who the invoice was issued to, and there is no way to export an already-issued e-CF invoice as a PDF. In production, `ecf_documents.signed_xml_storage_key` is `NULL`, so the PDF must be constructed from the `facturas` row, `tenants` metadata, and `ecf_documents` row rather than from stored XML.

## Scope
In:
- Modal "Cliente" section below `DialogDescription` and before `Items` (`cliente_nombre` with "Consumidor final" fallback, `cliente_rnc`, `ncf`).
- Export `formatDgiiDate`, `formatDgiiDateTime`, `resolveDgiiEnvironment` from `src/shared/lib/receiptTemplates.ts`.
- Pure mapper `buildInvoicePrintedEcf` in `src/features/billing/lib/invoicePrintedEcf.ts` + unit tests in `src/features/billing/lib/invoicePrintedEcf.test.ts`.
- "Descargar PDF" button in the modal footer (for e-CF invoices with an `ecf_documents` row) wired to `loadReceiptTenantForPrint`, `buildInvoicePrintedEcf`, `buildPrintedPdf`, and `saveFile`.

Out:
- No DB/Supabase/Electron main-process changes.
- No new dependencies.

## TDD
Mode: off (source: no project TDD config). Runner: `vitest`.

## Checks
- `npm run typecheck`
- `npx vitest run --config vitest.config.ts src/features/billing src/features/fiscal src/shared/lib/receiptTemplates.test.ts`
- `npm test`

## Checklist
- [x] T1 Modal client info section in `Billing.tsx`
- [x] T2 Pure mapper `invoicePrintedEcf.ts` + unit tests `invoicePrintedEcf.test.ts`
- [x] T3 "Descargar PDF" button wiring in `Billing.tsx`

## Acceptance Criteria
- Modal shows "Cliente" (fallback "Consumidor final"), "RNC/Cédula" when present, and "e-NCF / NCF" when present.
- `buildInvoicePrintedEcf` validates e-NCF prefix `E`, `ecf_documents` presence, accepted/accepted_conditional status, security code, and tenant RNC; builds `PrintedEcf`, QR URL (standard vs consumo `< 250k`), and `Factura-${encf}.pdf`.
- "Descargar PDF" button appears only when `ncf` starts with `E` and `ecfDocuments` has a row for the invoice, disables while generating, and shows errors via `toast.error`.
- `npm run typecheck` and `npm test` pass cleanly.
