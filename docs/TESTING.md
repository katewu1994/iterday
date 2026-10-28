# Verification guide

This document defines test boundaries and commands. Record actual command results separately; a checklist does not establish that a test has passed.

## Local test layers

| Layer             | Responsibility                                                                                                              | Command                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Static            | Strict TypeScript, React hooks, lint, production bundling                                                                   | `npm run check`          |
| Unit              | Calendar boundaries, event metrics, ancestor visibility, stable ordering, form validation                                   | `npm run test`           |
| Rules             | Actual deployed-rule syntax and SDK requests by owner, other user, anonymous user, cross-path and malformed writes          | `npm run test:emulator`  |
| Integration       | Google-provider emulator identity, transactions, conflicts, atomic logs, restore and persistent reviews                     | `npm run test:emulator`  |
| Browser           | Login and reload, hierarchical CRUD, board controls, reviews, responsive and keyboard interaction                           | `npm run test:e2e`       |
| Built browser app | The same desktop/mobile flows plus all-page layout, dark appearance, reduced motion and dialog focus, using compiled assets | `npm run test:e2e:build` |
| Hosting           | Real static server and SPA fallback for a nested route                                                                      | `npm run test:hosting`   |

The test wrapper uses an explicit `demo-iterday` project. It generates an ignored copy of the canonical rules with `demo-owner` as the only owner. Production rules keep an empty owner and deny all access until deliberately prepared for a real project. Tests must not use permissive rules or Admin SDK data access.

Browser tests use installed Google Chrome by default. The mobile project simulates an iPhone viewport, user agent and touch support on Chromium; it does not run Safari or a physical phone. Test fixtures are created only in isolated emulator sessions and are never exported to the normal local workspace. Screenshots are ignored under `.cache/screenshots/`. Stop any normal emulator session before testing to avoid port conflicts.

## Data integrity cases

- A stale Task or changed ordering neighbor rejects a write without changing state or adding a log.
- Retrying the same event operation preserves its original log and timestamp.
- Moving into Done sets `completedAt`; leaving Done clears it; repeated same-state actions preserve it.
- Pure reordering generates no status log. A failed atomic operation leaves no partial mutations.
- Global column order remains valid after applying and clearing an Epic/Story filter.
- Archived ancestors hide current descendants but leave the historical event counts intact.
- Owner SDK writes cannot edit or create descendants whose ancestors are archived in the final atomic state; moving to or from such parents is also rejected.
- Archived objects can only be restored before further edits. Task restoration preserves its status, completion time and ordering.
- Task due dates and daily review keys reject invalid calendar days, including non-leap century years. Malformed persisted dates do not crash Dashboard/Board rendering.
- An eight-Story/eight-Epic reorder with a status event stays within the Rules document-access budget.
- Restoring an ancestor leaves individually archived descendants archived; Story restoration requires a chosen state.
- A task that goes `todo → done → doing → done` contributes two completion events and one reopen, while current Done count is one.
- Review intervals are JST, Monday-start and half-open. Week IDs use the ISO week-year across New Year.
- Review writes reuse a period ID and recover saved text after a refresh.

## Temporary toolchain override

`package.json` scopes OpenTelemetry core 2.8.0 to Pub/Sub 5.3.1 under Firebase CLI. Pub/Sub only consumes `W3CTraceContextPropagator` from core. The tests in `tests/unit/toolchain.test.js` exercise the actual Pub/Sub injection/extraction adapter and the patched inbound Baggage entry limit; no cloud requests are made. CLI/Auth/Firestore/Hosting emulator checks cover the tooling used by this app, not every Firebase CLI product. Review the override again when upgrading CLI/PubSub, and remove it when upstream uses a fixed core version itself.

## External release gate

Emulator Google authentication is simulated. Real Google OAuth, mobile browser restrictions, authorized domains, cross-device cloud synchronization, production concurrency and actual Firestore query/index readiness must be verified separately after the user creates a project. Firestore Emulator does not enforce composite indexes. No local pass replaces these checks.
