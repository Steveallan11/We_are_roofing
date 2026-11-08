# Phase 0 follow-up — operational and security findings

Checked 2 November 2026. This is a read-only inspection. No database SQL, migration, policy update, backup, restore, DNS change or deployment was performed. The prior test results in `PHASE_0_BASELINE.md` apply to the committed production SHA, not the uncommitted branch reviewed below.

**Owner clarification:** the application is intentionally using its Vercel test URL for now; the custom-domain parking response is not being treated as an active test outage. The shared Luminary project is accepted for the current test phase. The owner asked to defer Storage and backup work while other product work continues. Those choices do not by themselves establish backup coverage or business-level access isolation, and the safeguards remain release prerequisites.

## 1. Public domain and deployment

**Observed:** the custom domain is not currently serving the application; the owner says the Vercel test URL is intentional. A GET of `https://www.weareroofing.co.uk/login` returned HTML redirecting the browser to `/lander`; `/lander` returned a parking page. The browser also reached the parking URL. DNS resolution showed `www.weareroofing.co.uk` CNAME to `weareroofing.co.uk`, whose A records were `13.248.213.45` and `76.223.67.189`; nameservers were `ns05.domaincontrol.com` and `ns06.domaincontrol.com`. This is a point-in-time observation, not a determination of domain ownership, registration status, cause or the required replacement DNS values.

Vercel still reports the domain as verified and associated with production deployment `dpl_6khi3zPpi62rWMZw8N8uyXn6D45y` at Git SHA `6209827e01ead96ad7226bc86a04278ac72e3ac8`. Its `https://we-are-roofing-roofiq.vercel.app/login` alias returned the Next.js application; Vercel reports that alias belongs to the same production deployment. This only verifies the login page and deployment metadata, not sign-in or business workflows. The previous baseline's HTTP 200 was a false-positive availability signal and has been corrected.

**Next:** the domain owner should inspect registrar status and Vercel's current domain configuration, record all existing DNS and mail records, and prepare a precise routing change with a rollback before making it. Do not infer the correct A/CNAME records from this report or alter nameservers blindly.

## 2. Production Supabase target and isolation

The publicly served JavaScript from the Vercel production login identifies `https://mkttjtltxownxsfqhucr.supabase.co`. The authenticated Supabase dashboard identifies that project as **Luminary**, in organization Luminary on the Free plan, with its primary database in London (`eu-west-2`). Vercel metadata associates the served alias with the production deployment. This is strong direct evidence for the production **browser** target; the current server-side secret values were not decrypted or independently compared.

The project's `public` schema lists roofing tables alongside tables apparently belonging to a separate education application. `main` is marked PRODUCTION in Supabase; its project selector showed only Luminary in that organization. That does not rule out staging in another organization or a separate preview configuration. No preview project identity or isolation was demonstrated. The Vercel environment inventory previously showed a preview URL and anon key, but no preview entry for the service-role key; whether a different source supplies it remains unknown.

## 3. Backups and recovery

The Supabase project overview says **Last backup: No backups**. Its scheduled-backup page says the Free plan does not include project backups. This does not rule out independent external backups, which remain unverified. Storage object backup and recovery are also unverified. No backup has been taken or restored during this inspection. A restore rehearsal could not be completed because no provider backup or confirmed isolated restore destination was available; creating a project or purchasing a plan would require a separate concrete decision.

Before migrations or an application rollout, the owner should establish an appropriately protected backup for both applications' database content, schema, Auth and required Storage objects, verify its recovery point, retention, encryption and access, and rehearse recovery in an isolated environment. Record the recovery point, timing, representative integrity checks and responsible operator. Do not restore over the live shared project. Paid backup options require explicit cost approval.

## 4. Migration history

The dashboard displayed 36 timestamp-versioned entries, latest `20260924194803_job_document_email_attachments`. The committed repository has 61 four-digit-versioned SQL files ending at 0061. The dashboard records `0026_job_activity`, `0027_diary_entries` and `0034_job_finance` under timestamp versions; 0026 and 0027 each occur twice. Its `0035_nurture_idempotency` is not the repository's `0035_material_vat_and_cis_costs.sql`. Other entries include historical import scripts not matching the numbered sequence. Version numbers and names therefore cannot be reconciled one-to-one from the dashboard.

The live policy page shows tables such as `survey_field_evidence` and `job_completion_details`, even though their corresponding numbered files do not appear as same-named history entries. This demonstrates that absent history entries alone cannot establish that a schema change is missing. File-by-file SQL comparison, deployed schema/objects, functions and any checksums still need read-only reconciliation. **Do not run `db push`, migration repair or replay the local files based on this list.** Untracked 0062 was not created or applied by this investigation; its actual application cannot be inferred solely from history names.

## 5. Live access and media

- The live `public.customers` policy named `Authenticated admin access` is `FOR ALL` and uses `(auth.role() = 'authenticated'::text)`, without a roofing business, role or membership predicate. PostgreSQL grants and the ability of an unrelated user to obtain a valid session were not tested, so this is an access-control weakness, not proof of a specific breach. The same dashboard lists broadly named `ALL` policies for other roofing tables; their exact predicates have not all been inspected.
- The project's live `survey-videos` Storage `SELECT` policy applies to the authenticated role and uses only `bucket_id = 'survey-videos'`; no job or business restriction appears in that rule. An authenticated insert policy also exists; its expression was not inspected. This materially weakens the private-bucket boundary for authenticated users of the shared project.
- `lib/auth.ts` `requireAdminApi` validates a Supabase session but does not itself check roofing membership or an admin role. Server routes use a service-role client, which bypasses RLS; each route needs explicit authorization. No hostile-user test or customer record access was performed.
- At inspection, `job-photos` and `lesson-offline` were marked public. `job-documents`, `survey-videos`, `survey-frames`, and `survey-images` were not marked public. Each bucket displayed an unset file size limit with a 50 MB effective value. No object content or public URL was opened. The 50 MB dashboard setting conflicts with the uncommitted branch's default 2048 MiB UI limit; actual upload behavior requires isolated testing.
- The committed knowledge upload routes call `ensurePublicStorageBucket` for `job-documents`; job document and drawing routes call `ensurePrivateStorageBucket` for the same bucket. `lib/storage.ts` updates an existing bucket's public setting. A knowledge upload can therefore change the access setting of the shared bucket, and a later document upload can change it back. No such endpoint was invoked here. Map all existing objects and consumers before any change.

Review user enrollment, session and table grants and actual access logs as an incident-triage matter. Do not expand team access. Any policy or bucket remediation must protect both applications, preserve current customer-facing links where appropriate and be tested in isolated staging before release.

## 6. Review of the pre-existing video-survey branch

This is a focused static review, not a full audit or an acceptance test. The branch and migration were left unchanged.

1. **Potential loss of recoverable recording:** `components/survey/VideoSurveyWorkspace.tsx:413`–`:424` calls `onSelectFile` and then unconditionally deletes the local saved recording. `onSelectFile` catches upload failures and returns normally (`:370`–`:379`), so a failed transfer can still be followed by local deletion. The imported-file flow differs. Fix and test interruption, storage quota and page-reload scenarios before use.
2. **Broad access:** untracked `0062_durable_survey_video_jobs.sql` grants authenticated users access to all upload/job metadata and bucket-wide video insert/select. The new upload and process routes check a valid session and job existence but do not establish roofing membership or per-job authorization. Do not apply the migration or expose the endpoints as written.
3. **Upload confirmation is client-asserted:** `video-upload/prepare/route.ts` `PATCH` accepts an `uploaded` state and updates by media ID without independently checking the object's presence, size or ownership. The client does a name lookup, but the server should verify the manifest/object relationship before queueing work. The processing payload accepts caller-supplied storage paths without checking that every object belongs to the job and completed manifest.
4. **Incomplete clips can be treated as completed work:** the worker catches individual video failures, and if any frames exist, can mark the processing job completed and set a job status while adding review flags for failed clips. Define explicit partial-success behavior and require acknowledgement/retry; never present failed coverage as complete.
5. **Capacity and durability remain unproven:** processing downloads an entire video into memory and uses one bounded execution for all clips; the worker handles at most one queued job per five-minute cron invocation. The 2048 MiB client default conflicts with the dashboard's 50 MB setting. Upload/session expiry, concurrency, worker interruption, mobile storage eviction and provider latency have not been exercised in staging.
6. **Compatibility and provider controls:** this branch removes the legacy multipart branch and changes processing responses to asynchronous jobs; audit API consumers before release. Gemini is only a flag/interface seam and is disabled by default; it must remain disabled until data-handling approval and an approved benchmark. Private frame preview remains unimplemented.

The branch's notes report earlier typecheck/build/tests, but those claims were not rerun as part of this read-only review. No real customer footage was used.

## 7. Recommended order

1. Triage domain routing, shared-project authorization and absence of provider backups with the relevant owners immediately; preserve current evidence and access logs.
2. Establish an agreed database **and** media backup with an isolated restore test, without changing the live database or disrupting the other application.
3. Reconcile migration history to actual schema and verify a genuinely isolated staging environment. Identify an owner for each issue.
4. Review this baseline and authorize the next bounded work package. Phase 1 implementation and production deployment remain separate; deployment requires explicit approval.
