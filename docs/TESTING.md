# Verification guide

This document defines test boundaries and commands. Record actual command results separately; a checklist does not establish that a test has passed.

## Local test layers

| Layer             | Responsibility                                                                                                              | Command                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Static            | Strict TypeScript, React hooks, lint, production bundling                                                                   | `npm run check`          |
| Unit              | Calendar boundaries, latest status metrics, ancestor visibility, stable ordering, form validation                                   | `npm run test`           |
| Rules             | Actual deployed-rule syntax and SDK requests by owner, other user, anonymous user, cross-path and malformed writes          | `npm run test:emulator`  |
| Integration       | Google-provider emulator identity, transactions, conflicts, atomic status timestamps, restore and persistent reviews                     | `npm run test:emulator`  |
| Browser           | Login and reload, hierarchical CRUD, board controls, reviews, responsive and keyboard interaction                           | `npm run test:e2e`       |
| Built browser app | The same desktop/mobile flows plus all-page layout, dark appearance, reduced motion and dialog focus, using compiled assets | `npm run test:e2e:build` |
| Hosting           | Real static server and SPA fallback for a nested route                                                                      | `npm run test:hosting`   |

The test wrapper uses an explicit `demo-iterday` project. It generates an ignored copy of the canonical rules with `demo-owner` as the only owner. Production rules keep an empty owner and deny all access until deliberately prepared for a real project. Tests must not use permissive rules or Admin SDK data access.

The development browser suite uses the default `npm run dev` entry point. Environment tests cover complete production settings being ignored locally, loopback previews of production builds, named local Auth sessions, both emulator connections, fail-closed initialization, and unavailable-emulator feedback without outbound cloud requests. A production build served on localhost is deliberately a local workspace, so real Google OAuth and cloud verification must use an authorized Hosting domain.

Browser tests use installed Google Chrome by default. The mobile project simulates an iPhone viewport, user agent and touch support on Chromium; it does not run Safari or a physical phone. Test fixtures are created only in isolated emulator sessions and are never exported to the normal local workspace. Screenshots are ignored under `.cache/screenshots/`. Stop any normal emulator session before testing to avoid port conflicts.

Vite stores optimized dependencies in each checkout's `.cache/vite/`. This keeps a test copy that shares `node_modules` from overwriting a running checkout's dependency cache and breaking module loading in an already open browser tab. After a development-server restart, reload any tab that remains on the error-recovery screen.

## Data integrity cases

- A stale Task or changed ordering neighbor rejects a write without changing state or timestamps.
- Retrying the latest operation preserves its original status times; a changed payload or older baseline fails.
- New Tasks set only the initial To Do time. Each transition updates just the destination time atomically with status and ordering. `todo → done → doing → done` retains one latest time per status, rather than two completion events.
- Entering Done sets `completedAt`; reopening clears it while preserving the latest Done status time. Same-state edits, pure reorders, archive and restore leave status times unchanged.
- Legacy Tasks recover latest times from read-only logs, using nanosecond ordering; newer per-Task fields win. Regular `updatedAt` is never treated as a status timestamp. Reopening a legacy Done Task preserves its known completion time.
- Rules require valid initial timestamps and reject absent, forged, future, wrong-type, removed or extra status timestamps. All new activity log writes, updates and deletes are denied.
- Owner SDK writes cannot edit or create descendants whose ancestors are archived in the final atomic state; moving to or from such parents is also rejected. Restore ancestors first; Story restoration requires a chosen status.
- Global column order remains valid after applying and clearing filters. An eight-Story/eight-Epic reorder stays within the Rules access budget.
- Task due dates and Review keys reject invalid calendar dates, including non-leap century years. Malformed stored due dates do not crash the UI.
- Period statistics count surviving Tasks once per latest status time, including archives. Deletes remove Tasks from live metrics; saved Review text and snapshots remain.
- Review intervals are JST, Monday-start and half-open. Week IDs use the ISO week-year. New snapshots replace old event metric maps while preserving handwritten text and createdAt; stale saves fail.
- Permanent deletion requires the confirmation dialog and exact `DELETE` text. Opening, loading and cancelling never delete. Offline failure preserves confirmation and does not queue work.
- Deleting an active or archived Epic / Story includes all descendants atomically. Stale confirmations, partial absence, concurrent additions/moves and oversized groups never widen the confirmed scope or partially delete it. A twelve-Story cascade stays within the Rules access budget; a retry of an entirely absent scope is a successful no-op.
- Actual client SDK tests cover Owner, anonymous, wrong UID, cross-UID, unknown and nested paths, malformed writes and fail-closed canonical Rules.
- Desktop/mobile browser tests verify status time display, replacement after transitions, reload, archived details, absence of Activity History, and Daily/Weekly reflection saves.

## Temporary toolchain override

`package.json` scopes OpenTelemetry core 2.8.0 to Pub/Sub 5.3.1 under Firebase CLI. Pub/Sub only consumes `W3CTraceContextPropagator` from core. The tests in `tests/unit/toolchain.test.js` exercise the actual Pub/Sub injection/extraction adapter and the patched inbound Baggage entry limit; no cloud requests are made. CLI/Auth/Firestore/Hosting emulator checks cover the tooling used by this app, not every Firebase CLI product. Review the override again when upgrading CLI/PubSub, and remove it when upstream uses a fixed core version itself.

## External release gate

Emulator Google authentication is simulated. Real Google OAuth, mobile browser restrictions, authorized domains, cross-device cloud synchronization, production concurrency and actual Firestore query/index readiness must be verified separately after the user creates a project. Firestore Emulator does not enforce composite indexes. No local pass replaces these checks.
