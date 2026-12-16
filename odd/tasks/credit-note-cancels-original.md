# Credit note cancels the original invoice

## Objective
When an e-CF credit note (E34) is issued for an invoice (E31/E32), the original invoice must become
`estado = 'cancelada'` (kept in the system, never deleted) and the credit note must not create a refund
expense. The note replaces the sale; it does not book a second cash movement.

## Problem
Today `public.cloudix_issue_credit_note` leaves the original at `estado = 'pagada'` and books the refund
as a `gastos` row in the open cash cycle (category "Devolución / Nota de crédito").

The reason to change is a product decision, not a double subtraction: an invoice voided by a credit note
must show as `estado = 'cancelada'` (kept, never deleted). The previous model was balanced (sale +X,
refund expense -X); it simply left the original looking like a live sale.

Once the original is `cancelada`, sales, cierre and reports already exclude it. Booking a refund expense
on top of that WOULD subtract the same money twice, so the expense is removed. And with no cash movement
recorded, requiring an open cash cycle (`CREDIT_NOTE_NO_OPEN_CYCLE`) is unnecessary.

## Scope
- `supabase/migrations/20261216120000_credit_note_cancels_original.sql` (new function body; file only,
  not applied).
- Client: `src/features/notas-credito/lib/creditNotesService.ts`,
  `creditNoteErrors.ts`, `creditNoteEligibility.ts`,
  `src/features/notas-credito/components/NotasCredito.tsx`, `IssueCreditNoteDialog.tsx`.
- Desktop mirror check: `electron/persistence/cloudApply.ts` (facturas pull) — report only.
- Tests: `test/ecf-credit-notes-migration.test.ts`, `test/sql/credit_notes.test.sql`, and the
  notas-credito unit tests.

## Constraints
- No production access (no Supabase/Cloudflare/Dokploy), no network, no commits/pushes/deploys.
- Historical credit notes are NOT backfilled: this only changes future issuances.
- Do not edit older migration files.
- Code, comments and docs in English; user-facing UI strings in Spanish.
- Do not weaken or delete existing assertions about the old migrations.
- Trade-off accepted: a cash refund on a later day for an invoice from an earlier cash cycle is no longer
  recorded automatically; the cashier records that cash-out manually.

## Checklist
- [x] T1 New migration `20261216120000_credit_note_cancels_original.sql`: same signature, `SECURITY DEFINER`,
      same `search_path` and REVOKE/GRANT; no open-cycle lookup, no refund expense, cancels the original,
      rejects an already cancelled original with `CREDIT_NOTE_ORIGINAL_CANCELLED`, returns `original_estado`.
- [x] T2 Client: result type, error mapping, eligibility, UI refresh and confirmation copy.
- [x] T3 Tests: migration text assertions, SQL suite, unit tests for errors/eligibility/service.
- [x] T4 Verification: typecheck, targeted vitest, full unit suite.

## Acceptance criteria
- Issuing a credit note sets the original `facturas.estado = 'cancelada'` (row kept).
- No `gastos` row is created by a credit note, and an open cash cycle is no longer required.
- Issuing on an original already `cancelada` fails with `CREDIT_NOTE_ORIGINAL_CANCELLED` and the Spanish
  message "Esta factura ya está cancelada."
- A cancelled invoice is not eligible in the UI.
- After a successful issue, the original row in the list reflects `estado: 'cancelada'`.
- The confirmation dialog no longer says the money leaves the cash drawer.

## Checks
- `npx tsc --noEmit`
- `npx vitest run --config vitest.config.ts src/features/notas-credito test/ecf-credit-notes-migration.test.ts test/fiscal-mapper-credit-note.test.ts`
- `npx vitest run --config vitest.config.ts` (full unit suite)
- `test/sql/credit_notes.test.sql` needs Docker (not available here; kept consistent with the file style).

## TDD
- Mode: off.
- Source: no project TDD config.
- Runner: vitest.

## Delivery
- Strategy: single-pr.

## Progress
- Branch `feat/credit-note-cancels-original`.
- T1–T3 implemented.
- Desktop mirror check: `electron/persistence/cloudApply.ts` `applyCloudFacturaRows` already applies
  `estado = excluded.estado` on `ON CONFLICT(id) DO UPDATE`, and
  `test/local-sqlite-facturas-pull.test.ts` already asserts an existing row updating to
  `estado: 'cancelada'`. No change needed.
- T4: `npx tsc --noEmit` clean; targeted vitest 7 files / 82 tests passed; full vitest 418 files passed,
  1 skipped (`test/local-sync-protocol.test.ts`, needs Docker), 3409 tests passed / 2 skipped.
- SQL test (`test/sql/credit_notes.test.sql`) not run: Docker unavailable.

## Next step
- Apply the migration in production only after the user's explicit OK (done by Claude, not opencode).
