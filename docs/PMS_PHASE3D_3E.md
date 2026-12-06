# Phase 3D: cashier shifts

## Release controls

Cashier shifts are available by default to authorized hotel staff. No environment variable enables or disables them; legacy `PARTNER_CASHIER_SHIFTS` values are ignored. Owners/managers/cashiers retain their existing role permissions. New cash collections/returns require the acting staff member’s open shift. Opening the first shift establishes the hotel reporting timezone used to date shifts.

Deploy compatible application and financial/refund workers first, then prepare the source indexes in `firestore.indexes.json`, before releasing this application version. Snapshot detail arrays/maps are exempted from unused single-field indexes; hotel/opener history indexes remain in source. Verify indexes and emulator/browser checks before release. Implementation does not publish indexes, deploy or backfill.

## Cash accounting

The existing `propertyPayments` records remain the money ledger. New cash records have `shiftId`, signed `cashEffectPaise` and (for corrections) `correctionOfShiftId`. Existing historical receipts are never assigned a shift. Initial manual collections use the same transaction integration as later collections. UPI, card-terminal and provider payments/refunds require no cash shift.

Opening cash is exact nonnegative paise physically counted, with no booking balance or revenue effect. Expected cash equals opening cash plus net cash collections minus physical cash returned. Same-open-shift reversals subtract the collection once. Reversals of historical or closed-shift cash receipts belong to the current staff member's shift, carry zero physical-cash effect and leave the earlier summary unchanged. Corrections appear separately from cash returns. Giving money back remains the existing authorized refund operation; its receipt cap and duplicate safeguards remain authoritative.

`cashierActiveShifts` uses a SHA-256 hotel/account key. Payment transactions read the active pointer and open shift, reauthorize the payment and shift action, then write the receipt and shift projection/revision together. A close reads the same shift and verifies its projection against source receipts before saving a permanent snapshot and deleting the pointer. Payment and close races serialize or reject; no receipt can commit against a closed shift.

Owners, managers and cashiers have `shift.operate`. Only the opener may close. Owners/managers have `shift.history`; other staff can inspect only their own shifts. Removal of access does not transfer the drawer: restore the opener's authorized access so that person can close. Count differences require explanations and create no financial entry. `cashierShiftRequests` retains actor/hotel-bound fingerprints and exact request receipts. Replay reauthorizes before returning the original result and does not require a new open shift.

## Shift dates

The first opened shift atomically records `hotelClosingState.reportingStart`, its timezone and activation timestamp. Shift dates use this hotel calendar timezone, frozen at activation, with no business-day offset. If the configured hotel timezone changes, new shifts require restoration of the recorded reporting timezone, preventing silent re-dating of coverage. Existing shifts can still close in their recorded timezone.

Every authoritative `todayTransaction` mutation advances `hotelClosingState.revision` in its Firestore commit. Shift opening and closing read that revision and their source receipts in-transaction and reject a changed review. Post-commit hotel cache invalidation remains outside retried callbacks. UI changes invalidate only the selected hotel's queries and preserve unrelated drafts.

## Bounded evaluation and UI

History pages contain 20 rows; shift source pages contain at most 50 rows per section. Histories sort newest first with document-ID tie-breaks and hotel-bound cursors. New cash activity is capped at 1,000 sources per shift, leaving that shift closable at the cap. Immutable shift snapshots retain source IDs, opener/closer names and IDs, timestamps, count, expected amount, reviewed revision and discrepancy reason.

Forms keep counts and reasons when validation or review changes. The first edit binds the submitted review revision; a stale submission refreshes the review without clearing those drafts. Requests persist their exact payload/key under account/hotel/workflow-scoped local storage before sending. Once uncertain, a later validation/authorization/network error cannot unlock the request. Reload restores exact retry. Storage failures prevent sending a new mutation. Saved shift HTML print endpoints authorize separately and render escaped immutable content.

## Local verification

Run `tests/closing.test.ts`, `tests/closing.emulator.test.ts`, and `tests/today-cache.test.ts`, followed by payment/folio/invoice/checkout-policy/stay-change regressions. Emulator tests accept only explicit localhost hosts and remove their disposable hotel/account/source records. Providers are disabled or mocked.

`FIRESTORE_EMULATOR_HOST=127.0.0.1:8092 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npx playwright test --config playwright.pms-closing.config.ts` exercises desktop/mobile with a Los Angeles device timezone, keyboard submission, discrepancy validation/draft retention and lost-response recovery after reload. Run TypeScript, lint, production build, worker build and `git diff --check` before release.
