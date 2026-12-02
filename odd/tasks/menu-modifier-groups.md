# Feature: menu-modifier-groups

## Objective
Add Uber/PedidosYa-style reusable modifier groups for dishes (e.g., "Elige tu carne" required pick 1 with extra prices; "Adicionales" optional up to N) across POS (`Venta`/caja, `Mesas`, `Camarera`), kitchen comanda, factura + e-CF, and the public digital menu, with optional per-option recipes that deduct inventory. Gate the feature at the `profesional` plan and above. Introduce a new "Menú" admin page with top tabs (`Resumen` | `Menú` | `Opciones` | `Horarios` | `Apariencia` | `Enlace y QR` | `Pedidos online`) replacing the cramped `PublicMenuAdminCard`, moving dish catalog CRUD out of `Ayuda → Soporte` into `Menú`, and renaming the sidebar entry "Menú digital" (`/menu-links`) to "Menú" while leaving the global sidebar otherwise unchanged.

## Problem
Dishes in CyberBistro currently only support flat add-on `extras` (`platos.is_extra`) on link-based digital menus, which lack reusable required/optional option groups, min/max selection rules, per-option quantities, option-level inventory recipes, and unified support across POS, kitchen tickets, facturas, e-CF, and the public digital menu. Additionally, dish catalog CRUD lives under `Ayuda → Soporte`, while digital menu configuration is squeezed into `PublicMenuAdminCard`.

## Why
Restaurants need structured dish customizations (proteins, sides, cooking temps, paid add-ons) that enforce selection constraints, calculate accurate prices and inventory deductions offline and online, print clearly for kitchen and customers, comply with DGII e-CF limits, and are managed from one cohesive "Menú" workspace.

## Scope
In:
- Cloud PostgreSQL schema migration for `modifier_groups`, `modifier_options`, `plato_modifier_groups`, `modifier_option_recetas`, plus nullable `opciones jsonb` columns on `consumos` and `digital_order_items`.
- Pure domain library `src/features/menu/lib/modifiers.ts` (validation, pricing, immutable snapshot building, fingerprinting, summary formatting, truncation, tolerant parsing) + unit tests.
- Desktop SQLite schema + two-way sync (`sync_outbox` / pull-push) for the 4 new tables and `consumos.opciones`, plus web read/write path.
- New "Menú" admin page with top tabs, relocating dish/category CRUD out of `Soporte`, adding the `Opciones` library, and dish `Opciones` + `Receta` tabs.
- POS (`Dashboard` + `Camarera`): modifier picker dialog, cart `lineId` keying, `orderWrites` with `opciones`, and checkout grouping by `plato_id` + options fingerprint (`Dashboard` + `MesaCloseAccountModal`).
- Inventory deduction for option recipes (desktop `tenantStore` + web `localFirst`), kitchen comanda option sub-lines, factura receipt formatting, and e-CF `NombreItem` / `DescripcionItem` mapping within DGII limits.
- Digital menu: public payload with modifier groups, dish sheet with modifier selection, server-side validation/pricing in order creation RPCs, and `Pedidos` accept carrying `opciones`.
- Plan gate feature `menu_modifiers` (`profesional`+), sidebar label rename ("Menú digital" → "Menú"), and e2e/regression pass.

Out:
- Applying any migration directly to production without explicit user approval.
- Replacing or altering existing `is_extra` historical order records beyond backwards-compatible handling.

## Constraints
- Offline-first on Desktop: new modifier tables and `consumos.opciones` must persist in SQLite and sync via `sync_outbox` (`localFirst.ts` IndexedDB must not be used for Desktop writes).
- Never key POS/digital cart lines or factura checkout grouping by `plato_id` alone; always include the options fingerprint.
- All new cloud tables use `uuid` primary keys (`gen_random_uuid()`) to avoid `platos` integer/negative temporary ID collisions.
- DGII e-CF XML must respect `NombreItem` and `DescripcionItem` character limits without XSD rejection.
- Do not apply DB migrations to cloud/prod without explicit user confirmation.
- Release ordering: the cloud migration `20261201190000_menu_modifier_groups.sql` MUST be applied to production BEFORE shipping any desktop/web build containing T3, because `mapConsumoPayload` now always sends `opciones` and PostgREST rejects unknown columns (it would block all consumo sync).
- Release ordering (T7): migration `20261201200000_digital_menu_modifiers.sql` MUST be applied after `20261201190000_menu_modifier_groups.sql` and before releasing T7.

## Decisions
- Groups are reusable across dishes and linked via join table `plato_modifier_groups`.
- Each sold line (`consumos`, `digital_order_items`) stores an immutable `opciones` JSONB snapshot array of `{group_id, group_name, option_id, option_name, extra_price, quantity}`.
- Unit price = `dish base price + Σ(extra_price × quantity)` (computed in integer cents to prevent float drift).
- Factura / e-CF emits one line per dish with the final unit price and puts chosen options in the description (respecting DGII length limits).
- Cart and checkout lines are keyed by `plato_id + options fingerprint` (never `plato_id` alone).
- New tables use `uuid` primary keys and follow `platos` / `recetas` RLS and Desktop SQLite + `sync_outbox` two-way sync patterns.
- Plan gate: `menu_modifiers` enabled for `profesional`, `empresarial`, and `corporativo`.
- UI strings in Spanish; code, identifiers, comments, and docs in English.
- Design mockups: https://claude.ai/artifact/BUMbMPXrfJixpVfJmZDf4X

## Tasks
- [x] **T1**: Cloud schema migration file (`modifier_groups`, `modifier_options`, `plato_modifier_groups`, `modifier_option_recetas`, RLS, indexes, `consumos.opciones`, `digital_order_items.opciones`) — applying to prod needs explicit user OK — commit d25deac (T1 migration file only, not applied to prod; T2 16 tests)
- [x] **T2**: Pure domain lib `src/features/menu/lib/modifiers.ts` (validation, pricing, snapshot, fingerprint, formatting) + unit tests — commit d25deac (T1 migration file only, not applied to prod; T2 16 tests)
- [x] **T3**: Desktop SQLite schema + two-way sync for the 4 new tables + `consumos.opciones`; web read/write path — commit bb57d725
- [x] **T4a**: Menú admin workspace shell (`MenuWorkspacePage`) with top tabs (`Resumen | Menú | Opciones | Horarios | Apariencia | Enlace y QR | Pedidos online`); move dish/category catalog CRUD out of `Soporte` (fixing `is_extra` persistence); `menu_modifiers` plan key; sidebar "Menú" without page-level lock — commits `84d0b59d`, `3d8093f9` (design alignment)
- [x] **T4b**: `Opciones` library CRUD + dish `Opciones` and `Receta` inner tabs — commit `cc0792bf`
- [x] **T5**: POS (`Dashboard` + `Camarera`): modifier picker dialog, cart `lineId`, `orderWrites` with `opciones`, checkout grouping by fingerprint (`Dashboard` + `MesaCloseAccountModal`) — commit `ccce8d6d`
- [x] **T6**: Inventory deduction of option recipes (desktop `tenantStore` + web `localFirst`), comanda print, factura receipt, e-CF `NombreItem` / `DescripcionItem` with DGII length limits — commit `a04c74a9`
- [x] **T7**: Digital menu: public payload includes groups, dish sheet with groups, server-side validation/pricing in create order RPCs, `Pedidos` accept carries `opciones` — commit `fcb880d8`
- [ ] **T8**: Plan gate feature `menu_modifiers` (`profesional`+), sidebar rename ("Menú digital" → "Menú"), e2e/regression pass

## Acceptance criteria
- Required and optional modifier groups enforce min/max selection and per-option max quantity both client-side (pure domain lib + UI) and server-side (digital menu RPCs).
- Two lines of the same dish with different modifier selections stay separate in POS/digital carts, `consumos`, `facturas`, and e-CF items, each using `basePrice + Σ(extra_price × qty)`.
- Sold lines retain their immutable `opciones` snapshot even if the group/option is later edited or deleted.
- Checkout deducts both the dish recipe (`recetas`) and each chosen option's recipe (`modifier_option_recetas`) multiplied by item quantity on both Desktop SQLite and Web.
- Kitchen comandas render chosen options beneath each dish; facturas and e-CF XML emit one line per dish variant with options in description within DGII length limits.
- Admin manages dishes, categories, modifier groups, schedules, appearance, QR/links, and online orders from the "Menú" workspace (`profesional`+ plan gate).

## Checks
- `npm run typecheck`
- `npm test` (Vitest)
- `npm run test:schema` (for SQLite schema changes)
- TDD mode: off (not configured; source: no project TDD config) — ordinary functional checks after every change, test coverage for all new logic (project norm).

## Delivery
- Work-unit commits per task on branch `feat/menu-modifier-groups`.
- Merge to `master` and push at the end per the user's delivery rule.
- Forecast: well above 400 changed lines across the full feature.
- Route per task: delegated direct (`agy` writer, Claude reviews).

## Progress
- T1, T2 done in commit d25deac (T1 migration file only, not applied to prod; T2 16 tests).
- T3 done in commit bb57d725:
  - Modified: `electron/persistence/schema.ts`, `electron/persistence/syncPullRegistry.ts`, `electron/persistence/cloudApply.ts`, `electron/persistence/payrollSyncStore.ts`, `electron/persistence/payrollSyncClient.ts`, `electron/persistence/tenantStore.ts`, `electron/persistence/ipc.ts`, `electron/main.ts`, `src/shared/lib/catalogContracts.ts`, `src/shared/lib/ordersLocal.ts`, `src/shared/lib/localFirst.ts`, `src/shared/types/electron.d.ts`
  - Added: `src/features/menu/lib/modifierTypes.ts`, `src/features/menu/lib/modifiersRepo.ts`, `src/features/menu/lib/modifiersRepo.test.ts`, `src/shared/lib/ordersLocal.test.ts`, `test/local-sqlite-modifiers.test.ts`
- T4a done in commit `84d0b59d` and aligned to mockup in commit `3d8093f9`:
  - Added: `src/features/menu/MenuWorkspacePage.tsx`, `src/features/menu/MenuWorkspacePage.test.tsx`, `src/features/menu/index.ts`, `src/features/menu/hooks/useDishCatalog.ts`, `src/features/menu/hooks/useDishCatalog.test.ts`, `src/features/menu/components/CategoryList.tsx`, `src/features/menu/components/DishList.tsx`, `src/features/menu/components/DishEditor.tsx`, `src/features/digital-menu/components/public-menu/DishDigitalFields.tsx`
  - Moved: `src/features/soporte/lib/catalogWrites.ts` & `.test.ts` → `src/features/menu/lib/catalogWrites.ts` & `.test.ts`
  - Modified: `src/features/soporte/components/Soporte.tsx` (kept `Usuarios` and `Mesas`, removed `Carta` and `Categorías`, added `?tab=carta`/`?tab=categorias` redirect to `/menu-links?tab=menu`), `src/features/digital-menu/components/public-menu/EditDishDialog.tsx`, `src/features/digital-menu/index.ts`, `src/features/menu-links/index.ts`, `src/features/menu-links/MenuLinksPage.test.tsx`, `src/app/components/AppLayout.tsx`, `src/app/routes.tsx`, `src/app/routes.test.ts`, `src/shared/lib/planFeatures.ts`, `src/shared/lib/planFeatures.test.ts`
  - Deleted: `src/features/digital-menu/components/PublicMenuAdminCard.tsx`, `src/features/digital-menu/components/PublicMenuAdminCard.test.tsx`, `src/features/menu-links/MenuLinksPage.tsx`
- T4-design done in commit `3d8093f9`: realigned Menú workspace UI to `Main.dc.html` (workspace header row, category column, horizontal dish cards with filter pills, underlined editor tabs, sticky "El cliente paga" footer via `priceRangeForDish`).
  - Modified: `src/features/menu/lib/modifiers.ts`, `src/features/menu/lib/modifiers.test.ts`, `src/features/menu/MenuWorkspacePage.tsx`, `src/features/menu/MenuWorkspacePage.test.tsx`, `src/features/menu/tabs/MenuTab.tsx`, `src/features/menu/components/CategoryList.tsx`, `src/features/menu/components/DishList.tsx`, `src/features/menu/components/DishEditor.tsx`, `src/features/menu/components/DishEditor.test.tsx`
  - Added: `src/features/menu/components/DishList.test.tsx`
- T4b done in commit `cc0792bf`:
  - Added: `src/features/inventario/lib/recipesRepo.ts`, `src/features/inventario/lib/recipesRepo.test.ts`, `src/features/menu/lib/modifierLibraryHelpers.ts`, `src/features/menu/lib/modifierLibraryOps.ts`, `src/features/menu/lib/modifierLibraryOps.test.ts`, `src/features/menu/hooks/useModifierLibrary.ts`, `src/features/menu/hooks/useDishRecipe.ts`, `src/features/menu/components/options/InsumoRecipePicker.tsx`, `src/features/menu/components/options/ModifierGroupList.tsx`, `src/features/menu/components/options/ModifierGroupEditor.tsx`, `src/features/menu/components/options/OptionRecipePanel.tsx`, `src/features/menu/components/DishOptionsPanel.tsx`, `src/features/menu/components/DishRecipePanel.tsx`, `src/features/menu/tabs/OpcionesTab.test.tsx`
  - Modified: `src/features/inventario/components/Inventario.tsx`, `src/features/menu/tabs/OpcionesTab.tsx`, `src/features/menu/components/DishEditor.tsx`, `src/features/menu/components/DishEditor.test.tsx`, `src/features/menu/tabs/MenuTab.tsx`, `src/features/menu/MenuWorkspacePage.tsx`, `src/features/menu/MenuWorkspacePage.test.tsx`
- T5 done in commit `ccce8d6d`:
  - Added: `src/features/pos/lib/modifierPickerState.ts`, `src/features/pos/lib/modifierPickerState.test.ts`, `src/features/pos/lib/cartLines.ts`, `src/features/pos/lib/cartLines.test.ts`, `src/features/pos/hooks/useDishModifiers.ts`, `src/features/pos/hooks/useDishModifiers.test.ts`, `src/features/pos/components/ModifierPickerDialog.tsx`, `src/features/pos/components/ModifierPickerDialog.test.tsx`, `src/features/pos/components/CartLineOptionsSummary.tsx`, `src/features/pos/components/CartLineOptionsSummary.test.tsx`, `src/features/billing/lib/groupConsumosForFactura.ts`, `src/features/billing/lib/groupConsumosForFactura.test.ts`, `src/features/dashboard/components/Dashboard.test.tsx`, `src/features/camarera/components/Camarera.test.tsx`
  - Modified: `src/features/pos/lib/orderWrites.ts`, `src/features/pos/lib/orderWrites.test.ts`, `src/features/dashboard/components/Dashboard.tsx`, `src/features/camarera/components/Camarera.tsx`, `src/features/billing/components/MesaCloseAccountModal.tsx`, `src/features/tables/components/Tables.tsx`
- T6 done in commit `a04c74a9`:
  - Added: `src/shared/lib/inventoryDeductions.ts`, `src/shared/lib/inventoryDeductions.test.ts`
  - Modified: `electron/persistence/tenantStore.ts`, `src/shared/lib/localFirst.ts`, `src/shared/lib/localFirst.test.ts`, `src/shared/lib/receiptTemplates.ts`, `src/shared/lib/receiptTemplates.test.ts`, `src/features/pedidos/lib/pedidosTypes.ts`, `src/features/pedidos/lib/comandaLines.ts`, `src/features/pedidos/lib/comandaLines.test.ts`, `src/features/dashboard/lib/printKitchenComanda.ts`, `src/features/cocina/lib/cocinaBoard.ts`, `src/features/dashboard/components/Dashboard.tsx`, `src/features/camarera/components/Camarera.tsx`, `worker/fiscal/mapper.ts`, `test/local-sqlite-modifiers.test.ts`, `test/fiscal-worker-dgii-mapper-parity.test.ts`
- T7 done in commit `fcb880d8`:
  - Added: `supabase/migrations/20261201200000_digital_menu_modifiers.sql`, `src/features/digital-menu/components/ModifierGroupSections.tsx`, `src/features/digital-menu/lib/modifierMapper.ts`, `src/features/digital-menu/lib/types.ts`, `src/features/digital-menu/link/DishExtrasModal.test.tsx`, `test/sql/digital_menu_modifiers.test.sql`
  - Modified: `src/features/digital-menu/PublicDigitalMenu.tsx`, `src/features/digital-menu/components/public-app/DishDetailSheet.tsx`, `src/features/digital-menu/components/public-app/DishDetailSheet.test.tsx`, `src/features/digital-menu/components/public-app/DishRow.tsx`, `src/features/digital-menu/components/public-app/DishRow.test.tsx`, `src/features/digital-menu/components/public-app/CartDrawer.tsx`, `src/features/digital-menu/components/public-app/CartDrawer.test.tsx`, `src/features/digital-menu/components/PublicMenuCartPanel.tsx`, `src/features/digital-menu/components/PublicMenuOrderScreen.tsx`, `src/features/digital-menu/lib/cartOperations.ts`, `src/features/digital-menu/lib/cartOperations.test.ts`, `src/features/digital-menu/lib/publicMenuPayload.ts`, `src/features/digital-menu/lib/publicMenuPayload.test.ts`, `src/features/digital-menu/link/LinkDigitalMenu.tsx`, `src/features/digital-menu/link/DishExtrasModal.tsx`, `src/features/digital-menu/link/lib/cart.ts`, `src/features/digital-menu/link/lib/cart.test.ts`, `src/features/digital-menu/link/lib/types.ts`, `src/features/pedidos/Pedidos.tsx`, `src/features/pedidos/lib/orderItems.ts`, `src/features/pedidos/lib/orderItems.test.ts`, `scripts/test-sql.sh`
- T8 audit & regression/e2e pass (uncommitted on `feat/menu-modifier-groups`):
  - Gate audit:
    | Entry point | Gate location | Status |
    | --- | --- | --- |
    | Menú workspace `Opciones` tab | `src/features/menu/MenuWorkspacePage.tsx:46,71,86,216,348` (`canUseFeature(plan, "menu_modifiers")`) | Covered (`MenuWorkspacePage.test.tsx`) |
    | Menú catalog & Dish editor `Opciones` / `Receta` / price range | `src/features/menu/tabs/MenuTab.tsx:171`, `src/features/menu/components/DishEditor.tsx:168,240,515,535`, `src/features/menu/components/DishOptionsPanel.tsx:54`, `src/features/menu/components/DishRecipePanel.tsx:202` | Fixed & covered (`MenuTab.test.tsx`, `DishEditor.test.tsx`) |
    | POS `useDishModifiers` (Dashboard, Camarera, mesas) | `src/features/pos/hooks/useDishModifiers.ts:40,45,64,106,118`, `src/features/dashboard/components/Dashboard.tsx:195`, `src/features/camarera/components/Camarera.tsx:184` (`Tables.tsx:277` is read-only data-driven) | Covered (`useDishModifiers.test.ts`) |
    | Checkout grouping & printing | `src/features/billing/lib/groupConsumosForFactura.ts:34`, `Dashboard.tsx:994,1088`, `MesaCloseAccountModal.tsx:189`, `receiptTemplates.ts`, `comandaLines.ts` | Data-driven (no gate needed) |
    | Digital-menu RPCs (`get_public_digital_menu`, `create_public_digital_order`, `get_menu_by_link`, `create_order_by_link`) | `supabase/migrations/20261201200000_digital_menu_modifiers.sql:20,98,335,369,700,851,1180` (`IN ('profesional', 'empresarial', 'corporativo')` matches `planFeatures.ts`) | Covered (`test/sql/digital_menu_modifiers.test.sql`) |
    | Link menu (`LinkDigitalMenu`, `DishExtrasModal`) | `src/features/digital-menu/link/LinkDigitalMenu.tsx:39,62,189,223`, `src/features/digital-menu/link/DishExtrasModal.tsx:59` (RPC returns `[]` on gated plans; `withParsedModifierGroups` strips `[]`) | Covered (`DishExtrasModal.test.tsx`) |
  - Sidebar label `"Menú"` and route `/menu-links` verified at `src/app/components/AppLayout.tsx:77`, `src/app/routes.tsx:49`.
  - Modified: `src/features/menu/tabs/MenuTab.tsx`, `src/features/menu/components/DishEditor.tsx`, `src/features/menu/components/DishEditor.test.tsx`, `src/features/menu/components/DishRecipePanel.tsx`, `src/features/pos/hooks/useDishModifiers.test.ts`, `src/features/digital-menu/link/LinkDigitalMenu.tsx`, `src/features/digital-menu/link/DishExtrasModal.test.tsx`, `src/shared/lib/receiptTemplates.test.ts`, `src/features/digital-menu/lib/publicMenuPayload.test.ts`
  - Added: `src/features/menu/tabs/MenuTab.test.tsx`, `test/menu-modifiers.e2e.spec.ts`

## Next step
Release checklist:
1. Apply `supabase/migrations/20261201190000_menu_modifier_groups.sql` to prod.
2. Apply `supabase/migrations/20261201200000_digital_menu_modifiers.sql` to prod.
3. Verify with `NOTIFY pgrst, 'reload schema'` / a smoke query.
4. Merge `feat/menu-modifier-groups` to `master`.
5. Release.
