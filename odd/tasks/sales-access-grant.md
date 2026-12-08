# Sales access grant for one accounting user

## Objective

The platform super admin can grant ONE specific `contabilidad` user the sales permissions (everything `cajera` can do), on top of the accounting ones. Only the super admin can grant or revoke it.

## Why

A business owner asked for their accountant to also sell at the register. The business admin must not be able to grant it themselves.

## Design

- `tenant_users.sales_access_granted boolean NOT NULL DEFAULT false`.
- Trigger `cyberbistro_guard_tenant_user_sales_access`: forces false for non-contabilidad rows (a role change revokes); raises 42501 when an end user who is not super admin changes the flag. Service role and migrations are allowed.
- `cyberbistro_has_tenant_role` = live body + one branch: active, granted contabilidad user passes any check that includes a sales role (cajera, cajero, ventas, vender, vendedor). Non-sales checks (e.g. `admin` only) are unaffected.
- `cloudix_resolve_tenant_memberships` recreated (DROP + CREATE, return type changed) with a trailing `sales_access_granted` column: it is the primary session path of the client.
- RPC `cloudix_super_admin_set_sales_access(p_tenant_user_id, p_granted)`: super admin only, contabilidad targets only.
- Client: grant rides the session (`salesAccessGranted` in useAuth / tenant session cache). `roleNav.hasSalesAccess` with union semantics in routes, sidebar, RoleGuard, consumo delete and invoice header editing. Invoice deletion stays admin only; default route stays `/billing`.
- Super admin → Usuarios: "También puede vender" checkbox on contabilidad rows only.
- No Electron SQLite schema change: the server stays authoritative.

## TDD

On. Runner: `npx vitest run` and `bash scripts/test-sql.sh`.

## Tasks

- [x] T1 Migration + SQL test (route: delegated to opencode; trigger: 2+ non-trivial files). Reviewed; membership RPC added by reviewer after finding the session path gap.
- [x] T2 Session plumbing (resolveTenantUserFromAuth, useAuth, tenantSessionCache). Started by opencode; finished inline by Claude with the owner's explicit OK after the opencode free quota ran out (fallback narrowed to missing-column errors only).
- [x] T3 roleNav + AppLayout + RoleGuard + Dashboard + Billing (inline, owner OK as above).
- [x] T4 Super admin UI + UsersTab tests (inline, owner OK as above).
- [ ] T5 Apply migration to production (reviewer, needs owner OK).
- [ ] T6 Grant the flag to the target user from Super admin (owner).

## Other role checks reviewed (unchanged)

- `waiterPresence` (digital-menu call-waiter presence): presence roles, not a sales permission.
- `Camarera` / `Entregas`: mesero-specific ownership rules.
- `HistorialSync`, `NotasCredito`, `fiscalEngine`: admin vs non-admin, unaffected.
- `Soporte`, `LimitsForm`, `tenantUserLimits`: staff management, unaffected.

## Verification (2026-12-08)

- `npm run typecheck`: clean.
- `npx vitest run`: 3402 passed, 1 failed = known Docker-dependent `test/local-sync-protocol.test.ts`.
- Affected suites: 101 files / 884 tests passed.
- `bash scripts/test-sql.sh`: all suites passed, including tenant_user_sales_access.
- `npm run build`: OK.
