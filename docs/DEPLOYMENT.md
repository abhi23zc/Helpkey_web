# GitHub CI and production deployment

Every push and pull request runs lint, route type generation, TypeScript, unit
tests, a Next.js production build, worker builds, Redis/Firestore worker tests,
and Firestore/Auth PMS, partner, and stay transaction tests. Emulator tests use
demo projects; payment providers remain mocked.

A push to a feature branch runs CI only. A push or merge to `main` calls the
reusable Deploy workflow after all three CI jobs succeed. Deployment uses the
tested commit SHA, skips commits superseded on `main`, builds the image before
replacing services, and waits for Compose readiness. A failed deployment does
not automatically roll back.

## Production requirements

- Repository secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`.
- GitHub environment: `Production`.
- VPS checkout: `/opt/helpkey/Helpkey_web`, with no modified tracked files and
  permission to fetch the private GitHub repository.
- Docker Engine and Docker Compose v2 with `up --wait` support.
- A complete `.env.local` on the VPS. GitHub secrets are not copied to this file.
  Compose supplies its `NEXT_PUBLIC_*` values as Docker build arguments; server
  credentials remain runtime environment variables. Set `REDIS_PASSWORD` and
  the provider and Firebase configuration required by the application.
- Firestore indexes must already be deployed and READY. This workflow does not
  publish indexes or rules. See `PMS_PHASE1.md` for the recorded index deployment.
- PMS operational features (allocation, payments, room calendar, housekeeping
  and amendments) are enabled for every hotel; no deployment environment
  switches are required and legacy flag values are ignored. Combined stay offers
  remain opt-in through `STAY_BATCH_OFFERS=1`. Each hotel's owner must still
  complete setup, run Settings → Verify inventory, and activate PMS. These
  operational steps are independent of CI success.

The Compose web health check verifies that the application responds. Successful
CI and container readiness do not verify live payment delivery, Firebase sign-in,
external provider credentials, or individual hotel setup.

## Verification on 13 November 2026

- Workflow syntax and reusable job wiring passed actionlint 1.7.7.
- ESLint passed with 0 errors and 95 existing warnings; TypeScript passed.
- 553 unit tests, 52 booking/worker integration tests, and 64 PMS/partner/stay
  integration tests passed. Two dedicated-port guest-details emulator tests and
  one live Razorpay sandbox test were not run.
- Worker bundles, the webpack production build, Compose validation, and the
  Linux production Docker build (default Turbopack) passed.
- The production image started without external networking. Readiness and the
  privacy-policy page returned HTTP 200; worker bundles, Sharp, and BullMQ were
  present. This image used no production environment credentials.
- The three deployment secret names exist in GitHub, and the most recent
  existing production deployment succeeded. Secret values and current VPS
  configuration were not inspected. No code was pushed or deployed by this review.

## Unified admin finances rollout

The admin workspace is enabled by default. Set `ADMIN_UNIFIED_FINANCES=0` on
the web service to retain the separate legacy pages during rollout or rollback.
The switch changes navigation only; existing financial commands and records are
preserved.

1. Deploy `firestore.indexes.json` to the intended Firebase project and wait
   until every admin summary, queue, search, and aggregate index is READY.
   Aggregate indexes must include every summed field, including the global
   totals; emulator tests do not enforce cloud composite-index requirements.
2. Rebuild and deploy web and projection workers together. Workers must recognize
   the `admin_finance` job kind. Use the existing queue Redis/outbox deployment.
3. Enqueue all hotel summaries with
   `npm run projection:backfill -- --kind=admin_finance --restart`.
   This command queues work; wait for workers to finish before verification.
4. Run `npm run projection:backfill -- --kind=admin_finance --verify` and inspect
   the finance coverage banner, projection errors, and remaining dirty records.
   Verification scans every property independently of the backfill checkpoint.
   Existing accounting issues remain visible and excluded from verified ready
   amounts; backfilling does not repair journal data or move money.
5. Run the read-only query planner audit using
   `npx tsx --env-file=.env.local scripts/audit-firestore-indexes.ts --explain --label-prefix=admin-finances. --project=<configured-project-id> --output=/tmp/admin-finance-index-audit.json`.
   Require no planner errors before enabling the workspace.
6. Enable the new navigation by removing the rollback switch or setting it to
   `1`, then smoke-test report verification, payout previews, settings, and
   legacy record links. Monitor `admin_finances.refresh_failed`, API errors,
   projection job failures, and coverage. Roll back navigation with the switch
   if needed; do not delete financial records or indexes.
