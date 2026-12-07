# Feature: ecf-propina-legal

## Objective
e-CF invoices with the 10% legal tip (propina) must be accepted by DGII instead of failing.
Reprocess the first affected invoice (Salpimentao factura 7473) so it reaches DGII.

## Problem / Why
`worker/fiscal/mapper.ts` validated `subtotal + itbis == total`, but `total` includes propina, so every
tipped invoice threw `FISCAL_XML_INVALID` (non-retryable) before submission, and the XML never declared
the tip. Per DGII e-CF v1.0 the legal tip is additional-tax code 001 (10%) and
`MontoTotal = MontoGravadoTotal + MontoExento + TotalITBIS + MontoImpuestoAdicional`.

## Scope / Constraints
- Shared `createUnsignedEcfXml` (E31 full e-CF and E32 RFCE both flow through it).
- Tip-free invoices serialize byte-identically (all new blocks gated on `propina > 0`).
- Production deploy = Dokploy file mounts of compose `Cloudix` (vpyQQ1s9634o_eLTdOiaK,
  appName bases-de-datos-supabase-lsx27y), service `fiscal-worker`; restart only that container.
- Production DB writes need explicit user OK (given: "arreglar esa factura").

## Checks
- `npx tsc --noEmit`
- `npx vitest run` for `test/fiscal-*.test.ts`
- TDD: project norm (typecheck + vitest after every change); RED observed for the RFCE fix.

## Tasks
- [x] T1 Root-cause from PROD (factura 7473 / ecf_documents / fiscal_outbox): propina 67.50 = 10% of 675.
- [x] T2 Verify DGII rule in official e-CF v1.0 format (tax 001, MontoTotal inclusive, XSD order).
- [x] T3 Header: balance includes propina; emit MontoImpuestoAdicional + ImpuestosAdicionales
      (001 / 10 / OtrosImpuestosAdicionales). Commit 7e91860a.
- [x] T4 Deploy T3 to worker (deployed mapper + patch only), restart fiscal-worker, requeue 7473.
      Result: DGII TrackId 8605acbc-783d-44bf-b94e-191805f2e879, status 4 "Aceptado Condicional",
      observation 11094 (header 001 amount not matched by item detail).
- [x] T5 Item detail: every billed line carries TablaImpuestoAdicional/TipoImpuesto 001. Commit a94028ed.
      Deployed (mapper v2) + worker restarted.
- [x] T6 RFCE: dgii-ecf crashes (`.map is not a function`) on a single ImpuestoAdicional; wrapper
      converts without the table and inserts the RFCE entry. RED observed, then GREEN. Commit 1c8dce9d.
      Deployed (dgiiAdapters) + worker restarted.
- [ ] T7 Watch the next tipped E31 (expect status 1 "Aceptado", no 11094) and next tipped E32 RFCE.
- [ ] T8 Deliver: merge to master, push, pull locally.

## Route
Direct inline (contained edits in 2 worker files + 2 test files).

## Known drift (not changed by this feature)
- Deployed worker `mapper.ts` never received commit a04c74a9 (NombreItem 80-char truncation +
  DescripcionItem with options). Only the propina patches were applied on top of the deployed file.
  Deploying a04c74a9 is a separate user decision.
- 3 `fiscal_outbox` jobs in `retryable_error` since 2026-11-06 (unrelated, pre-existing).

## Evidence
- Before: "Factura e-CF total mismatch: subtotal + itbis must equal total (796.5 != 864)."
- After: 7473 accepted (conditional) by DGII PROD on 2026-12-07 15:01 UTC.
- DGII source: Formato Comprobante Fiscal Electrónico (e-CF) v1.0, Totales fields 104-110, item field 34,
  Tabla I code 001 Propina Legal 10%.
