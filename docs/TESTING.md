# Verification guide

This document defines test boundaries and commands. Record actual command results separately; a checklist does not establish that a test has passed.

## Local test layers

| Layer             | Responsibility                                                                                                              | Command                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Static            | Strict TypeScript, React hooks, lint, production bundling                                                                   | `npm run check`          |
| Unit              | Calendar boundaries, latest status metrics, ancestor visibility, stable ordering, form validation                           | `npm run test`           |
| Rules             | Actual deployed-rule syntax and SDK requests by owner, other user, anonymous user, cross-path and malformed writes          | `npm run test:emulator`  |
| Integration       | Google-provider emulator identity, transactions, conflicts, atomic status timestamps, restore and persistent reviews        | `npm run test:emulator`  |
| Browser           | Login and reload, hierarchical CRUD, board controls, reviews, responsive and keyboard interaction                           | `npm run test:e2e`       |
| Built browser app | The same desktop/mobile flows plus all-page layout, dark appearance, reduced motion and dialog focus, using compiled assets | `npm run test:e2e:build` |
| Hosting           | Real static server and SPA fallback for a nested route                                                                      | `npm run test:hosting`   |

Settings coverage includes the redirect from `/my-space`, changing language without saving the username draft, deriving the username without writing a profile, saving and resetting a private override, competing tabs, offline retries, access denial across accounts and suspension, and English and Japanese layouts at desktop and mobile widths.

The test wrapper uses an explicit `demo-iterday` project. It generates an ignored copy of the canonical rules with `demo-owner` as the sole site approver and the full teams mode enabled. Additional Google identities must be invited and activate their accounts before using workspaces. The canonical Rules keep an empty site Owner and deny all access until deliberately prepared for a real project. Tests must not use permissive rules or Admin SDK data access.

The wrapper creates an ephemeral password for one pre-provisioned emulator identity. The SDK tests verify personal reads and writes, cross-UID denials, team creation and membership in both directions with a Google user, assignment, private team reviews, removal, denied site administration and Rules revocation with an existing session. Verify that switching away from teams mode disables team access while leaving the configured test login usable in Personal. Check wrong account and password feedback, reload, changing the username independently of the login name, and absence of registration controls in English and Japanese. Never use production credentials in tests.

The development browser suite uses the default `npm run dev` entry point. Environment tests cover complete production settings being ignored locally, loopback previews of production builds, named local Auth sessions, both emulator connections, fail-closed initialization, and unavailable-emulator feedback without outbound cloud requests. A production build served on localhost is deliberately a local workspace, so real Google OAuth and cloud verification must use an authorized Hosting domain.

Browser tests use installed Google Chrome by default. The mobile project simulates an iPhone viewport, user agent and touch support. Test fixtures are created only in isolated emulator sessions and are never exported to the normal local workspace. Screenshots are ignored under `.cache/screenshots/`. Stop any normal emulator session before testing to avoid port conflicts.

For a second browser engine, install the WebKit build matching the locked Playwright version with `npx --no-install playwright install webkit` and run `PLAYWRIGHT_CHANNEL=webkit npm run test:e2e:build`. Playwright runs the same desktop and mobile layouts. The mobile Chromium test drives touch events through CDP, including touch cancellation. WebKit uses pointer and keyboard events to check the same plan, cancellation and Undo. Open old bookmarks in independent tabs, then verify that earlier tabs still show the right private documents. Browser emulation cannot verify physical devices or real Google sign-in.

Vite stores optimized dependencies in each checkout's `.cache/vite/`. This keeps a test copy that shares `node_modules` from overwriting a running checkout's dependency cache and breaking module loading in an already open browser tab. After a development-server restart, reload any tab that remains on the error-recovery screen.

## Interface languages

- Check the sign-in page and an authenticated deep link with `?lang=ja` and `?lang=en`. Verify the Japanese browser default, saved override, cross-tab preference, disabled storage and failed translation download.
- Change language in Settings while a separate tab has a filtered board, a validation error, an unsaved review or a planning dialog open. Verify focus, Japanese keyboard announcements, retained input and unchanged query counters on that tab. Usernames, team names, task titles and review text must stay verbatim.
- Check the Japanese date labels and weekly range across New Year in Tokyo. Repeat the main workflows on narrow screens and with both browser engines. Verify native date controls separately on real devices.
- Check Overview counts with a delayed connection, a denied request and a workspace switch. Only transient online read failures should retry, once per affected count.

## Data integrity cases

- A stale Task or changed ordering neighbor rejects a write without changing state or timestamps.
- Retrying the latest operation preserves its original status times; a changed payload or older baseline fails.
- New Tasks set only the initial To Do time. Each transition updates just the destination time atomically with status and ordering. `todo → done → doing → done` retains one latest time per status, rather than two completion events.
- Entering Done sets `completedAt`; reopening clears it while preserving the latest Done status time. Same-state edits, pure reorders, archive and restore leave status times unchanged.
- Legacy Tasks recover latest times from read-only logs, using nanosecond ordering; newer per-Task fields win. Regular `updatedAt` is never treated as a status timestamp. Reopening a legacy Done Task preserves its known completion time.
- Rules require valid initial timestamps and reject absent, forged, future, wrong-type, removed or extra status timestamps. All new activity log writes, updates and deletes are denied.
- Owner SDK writes cannot edit or create descendants whose ancestors are archived in the final atomic state; moving to or from such parents is also rejected. Restore ancestors first; Story restoration requires a chosen status.
- Archiving an Epic is rejected while any non-archived Story is not Completed or any non-archived Task is not Done, including a Task restored concurrently after the scope query. Tests that need an archived ancestor with open work write the Epic status directly to simulate data archived before this requirement.
- Global column order remains valid after applying and clearing filters. An eight-Story/eight-Epic reorder stays within the Rules access budget.
- Task due dates and Review keys reject invalid calendar dates, including non-leap century years. Malformed stored due dates do not crash the UI.
- Period statistics count surviving Tasks once per latest status time, including archives. Deletes remove Tasks from live metrics; saved Review text and snapshots remain.
- Review intervals are JST, Monday-start and half-open. Week IDs use the ISO week-year. New snapshots replace old event metric maps while preserving handwritten text and createdAt; stale saves fail.
- Permanent deletion requires the confirmation dialog and exact `DELETE` text. Opening, loading and cancelling never delete. Offline failure preserves confirmation and does not queue work.
- Deleting an active or archived Epic / Story includes all descendants atomically. Stale confirmations, partial absence, concurrent additions/moves and oversized groups never widen the confirmed scope or partially delete it. A twelve-Story cascade stays within the Rules access budget; a retry of an entirely absent scope is a successful no-op.
- Actual client SDK tests cover Owner, anonymous, wrong UID, cross-UID, unknown and nested paths, malformed writes and fail-closed canonical Rules.
- Desktop/mobile browser tests verify status time display, replacement after transitions, reload, archived details, absence of Activity History, and Daily/Weekly reflection saves.

## Accounts, teams and planning

- Compare all fields on Personal documents before and after opening an existing account, including archived tasks, status clocks, review bodies and saved numbers. A loaded workspace must not introduce an assignee, inferred first start, schedule, dependency or automatic baseline on a legacy task.
- Exercise account approval, revoked invitations, suspension, restoration, independent teams, administrator changes, direct adds, concurrent additions, transfer versus leaving and removal. Test reads, queries, aggregates and writes using different authenticated SDK clients. Include wrong providers, duplicate IDs in different workspaces and attempts to edit someone else's private reflection.
- Create a team with only its name and add a member by account ID. Change that member's username in Settings while two teams are open. Check both rosters, assignment options, and existing task cards. Confirm that resetting to the email prefix preserves assignments, and that removing the last shared membership revokes access to the display name. Deny access to private settings, membership indexes, name lists, and legacy nickname writes.
- Verify assignment, cancellation, concurrent claims, reassignment after removal, rejoining, rankings across filtered results, and the working limits of a non-site-owner team. Switch between access, assignment and planning rollout modes in a temporary emulator without clearing data. Check both rejection while frozen and exact preservation after reopening.
- Exercise the Design → Build → Accept dependency chain. A Wednesday finish postponed to Friday moves two days of work to Monday and Tuesday, and acceptance to Wednesday. Its Tuesday deadline stays unchanged. Check manual work, missing dates, blocked chains, fork/join, archives, cycles, deleted links, operation retries, stale previews, cancellation and Undo.
- Check an approved member creating assigned work with a deadline, planned dates and earliest start in the same request. Include a confirmed cross-Epic move that also changes the assignee and status. Exercise more than 100 dependencies across multiple Stories and a 400-task baseline. Refuse partial graphs, stale receipts and oversized snapshots. A failed recalculation after completion must leave the completion intact and allow a fresh retry.
- Test both native and fallback calendar paths. Run `TZ=Pacific/Apia npm run test -- dates.test.ts scheduling.test.ts baselines.test.ts timeline.test.ts` and repeat with `TZ=America/Los_Angeles` to exercise skipped dates and daylight saving time. Verify that Tokyo week boundaries and workday calculations stay consistent.
- Save and compare two immutable baseline versions over the full Epic. Reconcile added, archived, moved and deleted work, distinguish calendar variance from workday duration, and count only the original dated cohort for actual progress. Validate server times at Tokyo midnight, reopened work and unavailable data.
- Run two browser sessions through a concurrent schedule update, review of the latest plan, stale Undo, delivery and private weekly reflections. Exercise navigation with an unsaved draft, sign-out from another tab, account switching, suspension, read-only teams, keyboard dependency controls, safe initial dialog focus and touch cancellation. Check long international names at 320 CSS pixels and verify that navigation labels stay within their own controls.
- Static Hosting checks exercise legacy paths and nested team, scheduling and journal routes. These verify SPA routing only. Use the browser suite to validate permissions and actual content.

## Temporary toolchain override

`package.json` scopes OpenTelemetry core 2.8.0 to Pub/Sub 5.3.1 under Firebase CLI. Pub/Sub only consumes `W3CTraceContextPropagator` from core. The tests in `tests/unit/toolchain.test.js` exercise the actual Pub/Sub injection/extraction adapter and the patched inbound Baggage entry limit; no cloud requests are made. CLI/Auth/Firestore/Hosting emulator checks cover the tooling used by this app, not every Firebase CLI product. Review the override again when upgrading CLI/PubSub, and remove it when upstream uses a fixed core version itself.

## External release gate

Emulator Google authentication is simulated. Real Google OAuth, mobile browser restrictions, authorized domains, cross-device cloud synchronization, production concurrency and actual Firestore query/index readiness must be verified separately on the authorized project. Firestore Emulator does not enforce composite indexes. No local pass replaces these checks.

## Reproducible scale baseline

Run `npm run test:performance` with the normal Node/toolchain and Chrome used by Playwright. The wrapper creates a disposable source snapshot, uses fixed demo identities, separate Auth (9299) / Firestore (8280) / preview (5284) ports, and excludes personal environment files and existing Emulator exports. Stop any other performance run using these ports first. It never connects to a production project. Data is seeded through the authenticated client SDK under the generated emulator Rules; no Admin bypass or relaxed seeding Rules are used.

Both 1,000 and 10,000 Task workloads are generated, divided across the three statuses. The benchmark records full-collection SDK-read cost as a comparison, then measures the built SPA's Board readiness, delivered document count, first switch to Japanese, edit-save and drag-save time. The language timer starts when Japanese is selected in a separate Settings tab and stops when the Board shows its Japanese heading. The benchmark asserts bounded first-page delivery, no additional Firestore activity on the Board when changing languages in either direction, and exact Overview totals. This is a same-day burst workload with real Emulator commit times. Review period tests separately verify archived inclusion, deduplication and empty ranges.

For three team runs without reseeding the 10,000-task personal fixture, use `npm run test:performance -- --team`. The wrapper keeps separate reports and writes `team-summary.json` with median and range of interaction times and maximum per-action read counts. The browser context and team data are fresh each run. Emulator and OS caches may warm up.

The additional team workload uses 8 Epics, 64 Stories, 1,024 Tasks and 60 dependencies. It measures switcher discovery, team confirmation, Overview and totals as cumulative milestones. Navigation probes use animation frames for the team shell, Overview heading, visible totals and the 75-card Personal Board. They retain the visible UI assertions. Compare navigation times only between runs with the same probe cadence. It opens Story counts on demand, filters Board, opens and saves a task, completes an unlinked task, creates an assigned task, previews and confirms its removal, loads a 128-task Gantt chart and changes one isolated date. It previews and saves a 128-row baseline, then clears and reapplies the overlay. A second SDK client then connects two tasks in different Stories. Completing one should reschedule the other while leaving the existing 60-edge chain out of the read set. Check `team-crud.json` for these separate counters.

| Counter | Scope |
| --- | --- |
| `ms` | Time from action through visible result. Observation of later listener traffic is outside the timer. |
| `queries`, `aggregates`, `listeners` | One-shot SDK list requests, count requests and new subscriptions |
| `documents` | List results plus added or changed committed query documents, including lookaheads. A removal may deliver no new documents. |
| `direct` | Point lookups or document listener deliveries |
| `transactions`, `transactionReads` | Attempts and distinct transactional document reads per attempt |

The benchmark limits initial Board delivery to 26 documents in each of the all-To-Do team views, including Assigned to me and Unassigned. It checks that single-row changes create no new listeners, deliver at most four list documents and use at most four transaction reads in this fixture. These are regression limits for isolated, uncontended tasks. Rebalancing, a changed page boundary, linked scheduling, role changes and competing writers can require extra reads and retries. For the 128-row baseline, creation rechecks 128 tasks, 8 Stories, the Epic and the new header path. The preview and repeated overlay require no additional reads. Keep wall-clock measurements separate from the read limits.

JSON results and failure traces are copied to `.cache/performance/` and remain ignored. The temporary workspace is removed after completion; normal `.firebase/data` is untouched. Delivered documents are application payload counts, not billed reads; timings include browser interaction and local process contention and do not establish a production latency SLA.

Integration regressions exercise multiple cursor pages, invalidation after archive, unseen global neighbors, global append/create positions, period queries, interrupted/concurrent migration, archived ancestry, Rules rejection of forged migration fields, and zero Task/log collection reads after migration. Production composite indexes and real-network/multi-device behavior still require an authorized deployment and separate verification.
