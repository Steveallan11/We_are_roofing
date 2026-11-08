# Phase 0 — production and safety baseline

Verified 2 November 2026; updated after follow-up dashboard inspection. This is a read-only operational investigation and documentation package, not a production change. **Phase 0 has unresolved safety gates and is not a release authorization.** Phase 1 must wait for review of these findings. See `PHASE_0_FOLLOW_UP.md` for detailed evidence and the video-branch review.

**Urgent correction:** the earlier HTTP 200 check established only that the domain returned a response. A subsequent GET and browser inspection showed a parking page, not the application. Vercel's domain association does not establish that public DNS currently routes to Vercel.

## Repository and deployment identity

- Canonical checkout: `branding-source`; GitHub repository `Steveallan11/We_are_roofing`, default branch `main`. GitHub metadata reports a public, non-archived repository. `git ls-remote origin refs/heads/main` reports `6209827e01ead96ad7226bc86a04278ac72e3ac8` on the verification date.
- Local HEAD is that same commit, but the checked-out branch is `phase-2-reliable-video-surveys`, with substantial **pre-existing uncommitted and untracked work**. This includes changes to the video processing route, capture UI, dependencies, Vercel configuration, worker and upload endpoints, and untracked migration `0062_durable_survey_video_jobs.sql`. This work was not authored, applied, verified or deployed in this package. Preserve it; do not infer deployment from the checkout.
- Vercel project `we-are-roofing`, project ID `prj_kpBsmkgB4dp95aVRAwChMjARAgJv`, team `roofiq`, uses Next.js and Node 24.x. Vercel reports production deployment `dpl_6khi3zPpi62rWMZw8N8uyXn6D45y` READY, sourced from `main` at the same SHA. Vercel lists `www.weareroofing.co.uk` as a verified alias, but public DNS and actual GET/browser tests show a parking page. `we-are-roofing-roofiq.vercel.app/login` serves the Next.js application and Vercel identifies it as the same production deployment. Authenticated workflows and data integrity were not tested. Vercel reports region `iad1` and SSO protection for previews.
- The **committed** `vercel.json` defines daily nurture and overdue-invoice crons. The uncommitted working copy adds a five-minute survey worker cron; this is not evidence of a production cron. No deploy, link, environment update, cron execution or production data change was performed.
- The committed README describes obsolete vanilla/Notion/Netlify software. `.github/workflows/deploy.yml` references two Netlify publish directories absent from the Git checkout. Verify GitHub Actions activity and Netlify ownership/settings before a separately reviewed retirement or replacement; do not follow those deployment instructions.

## Architecture and dependencies

Committed source is the existing Next.js App Router / React / TypeScript application with Supabase Auth, PostgreSQL and Storage, server-side service-role access, OpenAI processing, quotation and financial workflows. It has job/customer, survey, quote/version and acceptance, invoice/payment, variation, communications and historical data paths. The existing quote engine remains canonical. Source evidence does not establish the state of the live schema, RLS policies or bucket settings.

The clean commit was exported to an isolated temporary directory without `.env` files or `.vercel` configuration and installed with `npm ci --no-audit --no-fund`. Local runtime is Node 22.14.0/npm 10.9.2, different from Vercel's Node 24.x; lockfile resolves Next 15.5.24. The working checkout's installed React is 19.2.6 and Supabase JS 2.105.3; `npm ls --depth=0` reported two extraneous packages. The working tree adds `tus-js-client` in an uncommitted dependency change. Clean install success is not a security vulnerability audit.

## Supabase identity, migration and recovery

- The deployed production login bundle publicly identifies `mkttjtltxownxsfqhucr.supabase.co`; the matching Supabase dashboard names it `Luminary`, in London (`eu-west-2`), on a Free plan. This verifies the deployed browser configuration's target, not independently the current server secret values. The project also contains tables for another application, so its authentication boundary is shared. Preview identity and isolation remain unverified.
- Vercel environment metadata lists separate production and preview entries for `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; `SUPABASE_SERVICE_ROLE_KEY` is listed for production only, not preview. Sensitive values were not retrieved. Verify the actual server and preview configuration without disclosing credentials.
- The committed tree contains 61 SQL migration files through `0061_workflow_task_outcomes.sql`; untracked 0062 is separate. The dashboard shows 36 timestamp-versioned migration entries with different naming/version conventions, including duplicate names. Their record cannot be mapped one-to-one to the 61 files. Tables associated with newer files exist, so absence from the history does not prove SQL was not applied. Full schema and checksum reconciliation remain open; do not run migration repair or apply files blindly.
- The Supabase dashboard reports **no backups** and states that the Free plan does not include project backups. Other independent backups, Storage coverage and any restore test are unknown. No restore was rehearsed: no provider backup or isolated destination was established. No backup, restore, dump, test migration or production SQL was run.
- The live `customers` policy applies `ALL` with `auth.role() = 'authenticated'`, with no business membership predicate. The live Storage read policy for `survey-videos` similarly checks only the bucket ID for authenticated users. Subject to grants and valid project credentials, these rules do not isolate roofing records from other authenticated users of this shared project. `requireAdminApi` checks for a valid session, not a roofing role; privileged server paths also bypass RLS. Do not expand access until this is remediated and tested. Untracked 0062 likewise contains broad policies.

## Storage and privacy findings

The dashboard shows `job-photos` public; `job-documents`, `survey-images`, `survey-videos` and `survey-frames` private at inspection time, each displaying an unset 50 MB limit. This is not evidence of the content or historical exposure of any specific file. The committed video route copies extracted frames to `job-photos`. Knowledge upload routes request `job-documents` public while job document/drawing routes request that same bucket private; the shared helper changes existing bucket privacy, so these routes can flip the **whole shared bucket**. Avoid invoking them or changing bucket flags until consumers and links are mapped.

## Automated verification

Results below apply to the isolated **committed production SHA**, not the uncommitted video branch. No credentials or actual customer data were supplied. Tests are unit-level and do not establish live integration, real-device, permission or financial end-to-end correctness.

| Command | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | Passed; installed 562 packages in the isolated export. Deprecation notices included `fluent-ffmpeg` and `node-domexception`. |
| `npm run test:finance` | Passed: 5 files, 40 tests. |
| `npm run test:mcp` | Passed: 15 files, 94 tests. |
| `npx --yes vitest@3.2.4 run` | Passed: all 16 files, 96 tests, including the variation tests omitted by the named scripts. |
| `npm run lint` | Passed: 0 errors, 116 warnings. |
| `npm run typecheck` | Passed (`tsc --noEmit`, exit 0). |
| `npm run build` | Passed (exit 0): compilation, type/lint checks and generation of 80 static pages completed without production credentials. Webpack emitted cache-size warnings and Next.js repeated lint warnings. |

No application UI was changed; no authenticated application workflow or mobile/device inspection was performed. The domain HEAD response was a parking response. No preview deployment was created.

## Risk register

| Priority | Risk and evidence | Required mitigation / owner |
| --- | --- | --- |
| Critical | Public domain serves a parking page despite its Vercel alias; A records point to `13.248.213.45` and `76.223.67.189`, and `www` is a CNAME to the apex. | Domain owner investigate registrar status, DNS and required Vercel records before a separately reviewed change; preserve email and other DNS records. |
| Critical | Live customer policy and server session gate do not establish business membership; project contains another application's tables. | Security owner urgently review project-wide user access, grants and audit evidence; design and stage tenant-scoped controls without disrupting the other application. |
| Critical | Supabase Free-plan dashboard reports no project backups. | Owner establish a suitable independent database and Storage backup and isolated restore process, including both applications. Confirm cost before any paid plan change. |
| Critical | Production browser target is identified, but server configuration and the relationship between migration history and actual schema remain unverified. | Project owner and database operator independently confirm server configuration and reconcile migration history against live schema before migration work. |
| Critical | Backup and recovery capability unverified. | Database operator confirm retention, recovery point, Storage coverage and permissions; restore to an isolated project and validate representative data before rollout. |
| High | Public photo/frame path and possible public shared document bucket. | Security owner inventory live settings and consumers, assess exposure, design authorized signed reads and compatibility before any storage changes. |
| High | A broad live customer policy and privileged service-role paths lack verified business isolation. | Security owner inspect all deployed RLS and server authorization, test unauthorized and cross-business cases on isolated staging; restrict team expansion until verified. |
| High | Existing uncommitted 0062, worker, upload code and schedule differ from production and contain broad policies. | Engineering owner preserve and separately review this work; do not apply, schedule or deploy it while Phase 0 is under review. |
| High | Preview URL/key metadata differs from production and preview service-role entry is not listed. | Deployment owner verify preview isolation, secret configuration and cron protection before any stateful preview test. |
| Medium | README/Netlify workflow obsolete and may direct operators to the wrong deployment. | Deployment owner inspect active CI/integration settings, then retire or replace in a separate reviewed maintenance change. |
| Medium | Tests lack production-like integration, mobile capture, evidence privacy, recovery and live finance flow verification. | Engineering owner establish isolated staging and scenario-based regression tests before enabling features. |
| Medium | Local Node 22 differs from production Node 24; dependencies and dynamic `npx` test runner can drift. | Re-run on Node 24 in reproducible CI; consider pinning the test runner after review. |
| High | AI suggestions and current synchronous upload/processing can be mistaken for verified findings or durable evidence. | Require human review and source provenance; design reliable uploads/processing in their roadmap phases, and approve provider data handling before new-provider use. |

## Required verification and recovery procedure before a migration

1. An authorized operator independently confirms Vercel production project, Supabase organization/project reference and environment; verify a separate staging project. Do not print or commit credentials. Record the verification date and owners.
2. Use read-only administrative access to inventory live schema, migration versions and policies. Compare to the exact source commit and resolve differences; do not assume a filename was applied. Capture baseline counts and integrity checks for business records and evidence references without exporting customer data unnecessarily.
3. Confirm backup retention/recovery point and Storage object coverage. Restore into a separate isolated project and verify representative records, financial totals, authentication, policies and object access. Record recovery time and responsible operator.
4. Review an additive migration and compatibility plan, run it against isolated staging, verify counts, old/new readers, permissions and migration history, and document checkpoints. No destructive production migration without explicit approval.
5. On incident, disable the feature and stop its workers; investigate before further writes. A Vercel rollback only reverts application deployment, not database, Storage, email or external side effects. Rehearse any restore separately; do not overwrite production with a restore without explicit approval.

## Release status and next task

Implemented: Phase 0 documentation only. Tested: as recorded above. Deployed and production-verified: **no changes**. There is no migration or feature flag to roll back; revert the documentation if necessary while preserving the pre-existing branch work. The recommended next task is owner review and incident triage for domain routing, shared-project authorization and backup coverage, followed by full migration reconciliation and a restore rehearsal. See `PHASE_1_PLAN.md` for the gated security/media work; no Phase 1 implementation has begun.
