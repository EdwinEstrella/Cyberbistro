# Task Checklist: Per-Category Delivery Surcharge for Public Digital Menu

## Objective
Enable different prices for home delivery orders placed through the public digital menu (`/menu/:slug`) without duplicating dishes, via a generic per-tenant setting in `digital_menu_settings.delivery_surcharges`.

## Problem
Restaurants want higher prices for home delivery orders compared to in-store or pickup orders due to delivery costs, but maintaining duplicated dishes in the catalog causes inventory and pricing sync issues. Prices differ by dish category (e.g. "Platos Fuertes" +25, "Bebidas" +5).

## Decisions
1. Setting lives in `public.digital_menu_settings` as a new column `delivery_surcharges jsonb NOT NULL DEFAULT '{}'::jsonb`, CHECK `jsonb_typeof(delivery_surcharges) = 'object'`. Shape: `{ "<category name>": <non-negative number> }`.
2. Category matching is by `lower(trim(platos.categoria))` vs `lower(trim(key))`; a missing/empty category maps to `'General'`. Non-numeric or negative values count as 0.
3. Add `public.digital_menu_delivery_surcharge(p_surcharges jsonb, p_categoria text) RETURNS numeric` (IMMUTABLE, `SET search_path = pg_catalog, public, pg_temp`) implementing rule 2. Use it in both RPCs.
4. Surcharge applies ONLY when order is home delivery: `create_public_digital_order` with `v_delivery_mode = 'delivery'`. Pickup and in-store orders keep `p.precio`. Added once per unit to base price (NOT multiplied per modifier option): `unit = precio + surcharge + option extras`. Stored `price_snapshot`/`subtotal` and `orders.total` include it.
5. `get_public_digital_menu` keeps `price` as base price and adds `delivery_surcharge` per item.
6. Corporate company links (`/menu/c/:token`, `menu_links`) are OUT of scope.
7. Hiding categories is OUT of scope (`digital_menu_items.visible` exists).

## Tasks & Status
- [x] **T0**: Create feature document `odd/tasks/delivery-category-surcharge.md`.
- [x] **T1**: Migration `supabase/migrations/20261221120000_delivery_category_surcharge.sql` & SQL test `test/sql/delivery_category_surcharge.test.sql` + script update.
- [x] **T2**: Local desktop mirror audit (`electron/persistence/schema.ts` and `src/shared/lib/localFirst.ts`).
- [x] **T3**: Public menu frontend (`src/features/digital-menu/`) types, payload parser, delivery pricing helper, CartDrawer UI & floating button consistency.
- [x] **T4**: Admin setting UI (`usePublicMenuAdminData.ts` & component): "Precios para entrega a domicilio" section with per-category numeric inputs and pure save mapping.

## Acceptance Criteria
- Home delivery orders correctly sum category surcharges on base dish prices while leaving pickup/in-store orders at base price.
- Modifier extras are not multiplied by the surcharge.
- Menu payload exposes `delivery_surcharge`.
- Desktop mirror safely handles extra JSONB column.
- Frontend cart and total reflect delivery mode correctly.
- Admin UI allows editing category delivery surcharges.

## T2 Audit Findings (Local Desktop Mirror)
- IndexedDB local-first path: `src/shared/lib/localFirst.ts` stores whole `digital_menu_settings` row payloads in the mirror/outbox (`writeLocalMutationAtomically` merges payload into mirror; cloud push sends the same row), so the new `delivery_surcharges` JSONB field round-trips without schema changes.
- `src/features/digital-menu/hooks/usePublicMenuAdminData.ts` reads rows with `select("*")` / generic mirror reads and preserves `delivery_surcharges` when typing as `DigitalMenuSettings`.
- `electron/persistence/schema.ts` contains a legacy `digital_menu_settings (settings_json TEXT)` SQLite table that is not written by `enqueueLocalWrite` for this table (desktop either writes directly to cloud or uses shared tenant settings through `payload`), so no schema migration was needed.

## Verification
- `npx tsc --noEmit` — passed.
- `npx vitest run src/features/digital-menu src/features/pedidos` — passed (67 files, 517 tests).
- `npm test` — passed (419 files passed, 1 skipped; 3428 tests passed, 2 skipped).
- SQL suite not run locally (Docker unavailable); migration and `test/sql/delivery_category_surcharge.test.sql` are registered in `scripts/test-sql.sh`.
