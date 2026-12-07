# Feature: update-popup

## Objective
When a new version exists, users see a big centered popup (not a corner card they ignore) and can update
with one click. Works on desktop (electron-updater) and web (new deploy of cloudix-app).

## Problem / Why
- Desktop: `AppUpdateOverlay` is a 320px bottom-right card; users do not read it.
- Desktop: only one update check 3s after launch; a POS left open all day never learns of new versions.
- Web: no detection of new deploys at all; users keep running stale bundles until a manual reload.

## Scope
- T1 Pure policy (`updateModalPolicy.ts`): when to auto-open, snooze ("Más tarde" = remind in 2h),
  web build comparison. Unit tests.
- T2 Desktop main: periodic re-check every 2h (skip while downloading/ready).
- T3 Web: build emits `version.json` ({version, buildId}) + `__APP_BUILD_ID__`; renderer polls it
  (every 5 min + on tab focus) and raises the popup with "Recargar".
- T4 `AppUpdateOverlay` becomes a centered modal with backdrop, short copy, one big primary button.
- T5 Release: bump version, tag, publish (desktop auto-update picks it up); web auto-deploys from master.

## Constraints
- UI copy stays Spanish (existing product language), short. Code/comments in English.
- Never force-install: "Más tarde" always available (cashier may be mid-checkout).
- Checks: `npx tsc --noEmit`, `npx vitest run` (updates + affected), `npm run build`.

## Route
Direct inline (user cancelled agy; contained feature in src/features/updates + vite + electron updater).

## Progress
- [x] T1 policy + tests (RED then GREEN, 22 tests) — commit 55a4e170
- [x] T2 periodic re-check (RED then GREEN) — commit 1302a3c2
- [x] T3 version.json + __APP_BUILD_ID__ + watcher (tests with fake timers) — commit 55a4e170;
      `npm run build` emits dist/version.json and embeds the same buildId in the bundle.
- [x] T4 centered modal + content function + render test — commit 55a4e170
- [ ] T5 release: blocked on CI being green. master CI already red before this feature
      (digital menu SQL + 4 e2e from PR #106); fix in progress on branch fix/digital-menu-ci.

## Evidence
- tsc OK; vitest updates + updater suites 60/60.

## Decisions
- Auto-open only on "ready" (download already done silently); never force-install.
- Focus goes to the dialog, not the install button: barcode scanners send Enter.
- "Más tarde"/Escape snoozes 2h in memory; an app restart shows it again (intended).
