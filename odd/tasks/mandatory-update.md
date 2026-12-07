# Mandatory update (cloud-controlled minimum desktop version)

## Objective
Desktop installs below a minimum version, set in the cloud, must update. Poor connections must never stop a restaurant from selling.

## Problem
The update popup can be snoozed forever ("Más tarde"). Critical fixes (fiscal e-CF, sync) can stay off a register indefinitely, and nothing lets us require a version.

## Decision (user, 2026-12-07)
- The cloud controls a minimum version. It is raised only for critical releases. Not "always latest".
- Poor internet must not block work. Downloads are already differential (12.1.60→12.1.61: 1.9 MB of 119.7 MB, measured from the blockmaps).

## Behavior
- At or above the minimum, or with no policy known: unchanged (popup with "Más tarde").
- Below the minimum and the update not downloaded yet ("pending"):
  - a fixed, non-dismissable notice shows the download progress;
  - the register keeps working;
  - the app asks the updater to check at once instead of waiting for the 2h periodic check.
- Below the minimum and the update downloaded ("blocking"):
  - a full-screen popup titled "Actualización obligatoria";
  - it has no "Más tarde", and Escape does not close it;
  - its only action is installing.
- Offline: the last-known minimum is cached locally. Nothing can download offline, so the register keeps working, and it blocks once the download finishes.
- Web: out of scope. The web build always serves the latest deploy and already reloads.

## Scope
- Supabase table `app_release_policy`:
  - a single row holding `min_desktop_version` (`x.y.z`);
  - anon and authenticated can read it;
  - no client writes (changed via SQL/dashboard only).
- Renderer:
  - a pure policy (version compare, mandatory state);
  - a policy fetch with a localStorage cache;
  - AppUpdateContext wiring;
  - overlay mandatory variant and pending notice.

## Constraints
- A production DDL apply needs the user's explicit OK. The migration ships as a file and the apply is a separate step.
- The barcode-scanner rule stays: focus goes to the dialog, never to the install button.

## Tasks
- [x] T1 Migration `app_release_policy` + SQL test (route: inline, 2 files mechanical)
- [x] T2 Pure policy `minimumVersion.ts` (compare, isBelowMinimum, resolveMandatoryUpdate, parse) + tests (inline)
- [x] T3 Policy fetch + last-known cache `releasePolicy.ts` + tests (inline)
- [x] T4 Context + overlay mandatory variant + pending notice + tests (inline)
- [ ] T5 Typecheck, vitest, build; PR; CI green
- [ ] T6 Apply migration to prod (needs user OK); verify the select as anon

## TDD
- Mode: on.
- Source: user norm "always-run-tests" (tests for every change).
- Runner: vitest; SQL via scripts/test-sql.sh in CI.

## Acceptance
- Below the minimum with the update ready, the popup has no way to dismiss it.
- Below the minimum while downloading, the notice shows and the app stays usable.
- At or above the minimum, behavior is unchanged.

## Progress
- Branch `feat/mandatory-update` created from master 1878e9a8.
- T1 66a0d073: migration + SQL test (passes on local Postgres 16, wired into scripts/test-sql.sh).
- T2+T3 500ca948: minimumVersion.ts + releasePolicy.ts, 15 tests RED then GREEN.
- T4: mandatory modal variant, pending notice, context wiring (policy every 30 min + on focus; below min asks the updater at once, then every 10 min). updates suite 72/72, tsc clean, build OK. Full vitest 3402 pass; the 1 failure is local-sync-protocol (local Docker Compose unavailable; known, passes in CI).
- Next: T5 PR + CI, then T6 prod apply (needs user OK).
