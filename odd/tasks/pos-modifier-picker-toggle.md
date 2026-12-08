# Tenant switch "Use dish options at the point of sale"

## Objective
Add a per-tenant boolean `tenants.pos_modifier_picker_enabled` (default `true`). When `false`, the cash register (`Dashboard`) and the waiter app (`Camarera`) add a dish directly at its normal price: no picker, no "has options" badge, no "edit options" action on cart lines. The digital menu and the menu editor keep showing and using the options.

## Problem
A restaurant uses dish options (modifier groups such as "choose your meat") for its public digital menu. At the register, tapping such a dish opens `ModifierPickerDialog` with too many steps, blocking fast billing. Today there is no way to separate the two: both screens read groups from `useDishModifiers`.

## Behavior
- `pos_modifier_picker_enabled = false`: POS and waiter app behave as if the dish had no modifier groups. Digital menu (`src/features/digital-menu/**`) and menu editor (`src/features/menu/**`) are unaffected.
- `true`, missing, `null` or unknown column: current behavior. A missing value must mean `true`, never `false`.
- While the setting is still loading: treat as enabled (current behavior).
- Existing plan gating `canUseFeature(plan, "menu_modifiers")` is preserved.

## Scope
- Supabase migration `supabase/migrations/20261208120000_tenant_pos_modifier_picker.sql` (file only, not applied).
- Billing settings loader `src/shared/lib/tenantBillingSettings.ts` (row type, normalized field, select chain with fallbacks).
- Local mirror / SQLite tenant whitelists (`electron/persistence/cloudApply.ts`, `src/shared/lib/localFirst.ts`).
- Ajustes UI: types, payload builder, and the Facturación tab checkbox.
- POS and waiter app wiring: `useDishModifiers` option `pickerEnabled`, `Dashboard`, `Camarera`.
- Tests.

## Constraints
- No production access, no network commands, no commits/pushes/branches.
- UI copy in neutral Spanish; code, identifiers, comments and docs in English.
- Do not weaken, skip or delete existing test assertions.
- A production DDL apply needs the owner's explicit OK; it is a separate step.

## Checklist
- [x] T1 Migration `20261208120000_tenant_pos_modifier_picker.sql` (`boolean NOT NULL DEFAULT true` + comment), not applied.
- [x] T2 `tenantBillingSettings.ts`: row type, `posModifierPickerEnabled: boolean` normalized as `!== false`, new top-level select with existing fallbacks.
- [x] T3 Local whitelists: `pos_modifier_picker_enabled` in `cloudApply.ts` and `localFirst.ts` (SQLite tenants stores settings in `settings_json`, no DDL column needed).
- [x] T4 Ajustes: types, payload builder, and "Pedir opciones del plato en caja" checkbox in the Facturación tab (no POS/sales tab exists).
- [x] T5 `useDishModifiers`: `pickerEnabled === false` makes `enabled` false, `groupsForDish` return `[]`, and skips loading the catalog.
- [x] T6 Wire `Dashboard` and `Camarera` to the normalized setting (default enabled while loading).
- [x] T7 Tests: `useDishModifiers`, `tenantBillingSettings`, `ajustesPayload`, `localFirst`.
- [ ] T8 Apply migration to production (needs owner OK; done by reviewer).
- [ ] T9 Set `pos_modifier_picker_enabled = false` for Comedor Nuevo Milenio (`f31ec4ec-a0bf-4e96-826a-4be68afdc22f`) after the migration (needs owner OK; done by reviewer).

## TDD
- Mode: on.
- Source: project convention (tests for every change; RED before GREEN).
- Runner: `npx vitest run`.

## Acceptance
- With `pickerEnabled: false`, `groupsForDish` returns `[]` even when the catalog links groups to the dish, and the catalog is not loaded.
- With the column missing or `null`, `posModifierPickerEnabled` is `true`.
- The new field is part of the Ajustes save payload.
- POS and waiter app add the dish directly; digital menu and editor unchanged.

## Checks
- `npx tsc --noEmit` (or `npm run typecheck`).
- `npx vitest run src/features/pos src/shared/lib/tenantBillingSettings.test.ts src/shared/lib/localFirst.test.ts src/features/ajustes src/features/dashboard src/features/camarera`.
- `npx vitest run` (known environmental failure: `local-sync-protocol`, needs local Docker Compose).

## Progress
- Branch `feat/pos-modifier-picker-toggle` (from master 1878e9a8).
- Tests written first (RED): 6 failing assertions across the four updated suites.
- Implementation completed.
- `npm run typecheck` (`tsc --noEmit`): clean, exit 0.
- `npx vitest run src/features/pos src/shared/lib/tenantBillingSettings.test.ts src/shared/lib/localFirst.test.ts src/features/ajustes src/features/dashboard src/features/camarera`: 16 files, 205 tests passed.
- `npx vitest run` (full): 417 files passed, 1 failed (`test/local-sync-protocol.test.ts`, needs local Docker Compose — known environmental failure). 3388 tests passed, 1 failed, 1 skipped.
- Reviewer owns the migration apply and the Nuevo Milenio setting.
