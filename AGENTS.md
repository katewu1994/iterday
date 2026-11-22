# Iterday — Project Instructions

## Architecture and scope

- Read `README.md`, `docs/ARCHITECTURE.md`, `docs/UI_DESIGN.md`, and the relevant source/tests before changing behavior.
- Keep one React + TypeScript strict + Vite application at the repository root. The package is `iterday-web`; the product is Iterday and the UI logo is `iterday.`.
- Use React Router, MUI (Material UI) with the Focus theme in `src/app/theme.ts`, Font Awesome icons via `src/components/icon.tsx`, React Hook Form/Zod, dnd-kit, and Firebase's modular Web SDK. Keep data access in Repository/Service modules and authentication in one provider.
- Follow GoogleChrome modern-web-guidance: prefer native platform features over JavaScript re-implementations (native `<dialog>` with `showModal()`, native `<select>`/date inputs, cascade layers `reset → mui → app`, `light-dark()`, `:has()`, container queries). Use Baseline widely available features; newer features need a fallback or must be progressive enhancement.
- Publish the static SPA with classic Firebase Hosting. Do not introduce SSR, an independent backend, Cloud Functions, App Hosting, AI, Milestones, or collaboration features without an explicit scope change.
- Maintain the Epic → Story → Task hierarchy, Google sign-in, Owner control, CRUD, archive/restore, Kanban, Dashboard, per-Task latest status timestamps and Daily/Weekly Reviews.
- Follow the Focus UI baseline: comfortable density, restrained colors, English labels, multilingual content, keyboard/mobile support, and truthful empty/loading/error states. Do not add decorative slogans or production sample data.

## Data contracts

- Store current business data in four sibling collections under `users/{uid}`: `epics`, `stories`, `tasks`, and `reviews`. Existing `activity_logs` are read-only compatibility input for older Tasks; never append new logs. Stories reference `epicId`; Tasks reference `storyId`. Do not add fields or collections without reviewing the model change.
- Preserve the types and enums in `src/domain/types.ts`. Task status is `todo`, `doing`, or `done`. Dates use `YYYY-MM-DD`; status timestamps use `serverTimestamp()`.
- Compute calendar statistics in `Asia/Tokyo`, with Monday-start, half-open periods and ISO week-years.
- Mutations depending on existing state use `runTransaction()`. Read and validate the entity, ancestors and operation baseline; atomically write status, its latest `statusChangedAt` timestamp, completion time and required ordering.
- Transaction callbacks may retry: keep side effects outside them, reuse a stable operation ID per request and verify the entity’s bounded `lastOperationId` receipt and intended values. Creation reuses its entity ID. Deletion retries succeed only if the entire confirmed scope is absent; partial absence conflicts. Stale/offline/failed operations preserve input and report failure; do not fall back to unchecked batch writes.
- Entering Done sets `completedAt`; leaving Done clears it. Entering a status replaces only that status’s `statusChangedAt` entry. Leaving Done preserves `statusChangedAt.done`. Same-state edits, ordering and archive/restore preserve all status times. New Tasks initialize To Do to the creation time and other slots to null.
- Archive only the selected object. Archiving an Epic requires every non-archived Story under it to be Completed and every non-archived Task under it to be Done; the archive transaction re-reads that scope. Rules cannot enumerate descendants, so this is a client guarantee and older archived Epics may still contain open work. Active views and parent selectors share ancestor visibility; status timestamps remain available in read-only archived Task details. Restore ancestors first. Story restoration requires an explicit target status without an activity event; Task restoration preserves status, completion time, status timestamps and ordering.
- Task ordering belongs to the Owner's global status column. Filtering is a projection; never renumber only a filtered subset. Sort by `sortOrder`, then stable lexical `id`, with conflict checks and bounded atomic rebalancing.
- Current task completion ratios use visible tasks. Period metrics count each surviving Task once per status at its latest entry time, including archived Tasks; they are mutable snapshots, not historical event counts. Deleted Tasks leave live metrics, while saved Review text and snapshots remain. Active Stories counts active Stories whose Epic exists and is active.
- Reviews use fixed period IDs and merge upserts; handwritten content remains separate from live statistics. Preserve `createdAt` and reject stale edits.
- Keep Tasks scoped to page / parent / status queries with cursor pagination. Never use loaded pages as global ordering or aggregate totals. Review queries use selected Tokyo periods and include archived Tasks. Migrate legacy status times once per Task with bounded provenance; preserve existing clocks and reject unsupported changes.
- Keep `firestore.indexes.json` consistent with `docs/QUERIES.md`. Emulator success does not validate production composite indexes.

## Security and verification

- Rules must require authentication, equality between authenticated UID and path UID, and equality with the single configured Owner UID. Email and frontend checks never replace Rules.
- Missing Owner/production configuration fails closed. Never loosen Rules to allow all users or all signed-in users.
- Only Google sign-in, sign-out and session restoration are in scope. Non-Owners see Access denied and can sign out.
- Use both Auth and Firestore Emulators with explicit demo projects and test identities. Emulator connection failure must not switch to production.
- Validate Rules using actual client SDK requests for Owner, anonymous, wrong UID, cross-UID paths, unknown collections, nested paths and malformed writes. Do not use Admin SDK to bypass the permissions being tested.
- Preserve tests for atomic status timestamps, retry deduplication, competing clients, Done/reopen timestamps, archived ancestry, restoration, global ordering, invalid dates and failure feedback.
- Run relevant lint, typecheck, unit, build and Emulator checks. Report actual results and unverified limits. Real OAuth, mobile compatibility, production queries and concurrency require separate verification.
- Protect existing local files and Emulator data. Keep personal environment values, Owner-specific Rules, credentials, build output, detailed audit evidence and implementation history out of Git.
- Do not invent project IDs, Owner UIDs or credentials. Cloud resource creation, configuration and deployment require explicit authorization; local preparation is not deployment.
- Firebase-specific skills, when used, should come from the official `firebase/agent-skills` project. Their generic examples do not override these data, security or product contracts.

## Git and documentation

- Do not create commits, push branches or open pull requests without an explicit user request.
- Before every commit, inspect the complete staged diff and confirm that all changes belong to the task.
- Scan staged content for API keys, tokens, passwords, private keys, personal information and machine-specific absolute paths. If potentially sensitive content is found, stop before committing and notify the user; do not silently redact or commit it.
- Use concise English commit messages. After a push, report the branch, commit identifier and PR URL when applicable.
- Keep public documentation focused on project behavior, setup and technical contracts. Local implementation plans and detailed security reports remain ignored; do not add links that require those private files.
