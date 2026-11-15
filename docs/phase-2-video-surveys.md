# Phase 2 video survey implementation notes

**Status:** Milestone A code is prepared on a review branch, but its acceptance condition is not yet met. Staging database setup, a configured worker deployment, and physical-device/network testing remain required before calling it complete or enabling any Milestone B provider.

The durable workflow is guarded by `DURABLE_VIDEO_SURVEYS_ENABLED=true` and defaults to off. With the flag off, the existing video screen and processing handler remain in use, and the new worker and upload endpoints return 404. No worker schedule is configured in this release: the previous five-minute schedule is not supported by the current Vercel Hobby plan. Do not enable the flag until the database, private media access and a suitable worker have been verified in isolated staging.

## Milestone A changes

- `components/survey/VideoSurveyWorkspace.tsx`: camera capture and video import now save recoverable media to IndexedDB, upload directly to private Supabase Storage through TUS in 6 MiB chunks, show byte progress, and offer a retry action. Browser upload URLs are fingerprinted so selecting the saved file again can resume an incomplete transfer. The configured client-side size cap defaults to 2048 MiB.
- `lib/survey/recordingStore.ts`: IndexedDB recording and segment persistence. Interrupted recordings can be restored as a local file where the browser retained its data.
- `app/api/survey/video-upload/prepare/route.ts`: authenticated bucket preparation and server-side upload manifest status.
- `app/api/survey/process-video/route.ts`: user requests create idempotent processing jobs and return immediately. The prior FFmpeg/transcription/OpenAI flow runs only through the authenticated worker path. Completed clip outputs are reused on retry, new extracted frames remain in the private `survey-frames` bucket, and this route no longer copies them into public `job-photos`.
- `app/api/survey/process-video/worker/route.ts` and `vercel.json`: cron worker claims one queued job per run, uses bounded retries and stale-running recovery, and continues independently of the survey screen.
- `supabase/migrations/0062_durable_survey_video_jobs.sql`: additive processing queue, upload manifest, per-clip retry metadata and authenticated Storage policies. It is proposed and unapplied.
- `lib/survey/analysisProviders.ts`: provider interface and a server-side Gemini flag that defaults off. This is only the integration seam; Gemini calls and its admin test screen are not enabled in this milestone.

## Configuration

Required server configuration for the worker:

- `CRON_SECRET`: Vercel cron authorization secret.
- `SURVEY_WORKER_TOKEN`: independent random server-only token used by the internal processing path.
- Existing Supabase URL, anon key and service-role key remain required by the application; the service-role key stays server-side.
- `NEXT_PUBLIC_SURVEY_VIDEO_MAX_MB`: optional browser-side size limit; defaults to `2048`.
- `GEMINI_VIDEO_ANALYSIS_ENABLED=false`: keep disabled until the paid account, data terms, retention and customer-media approval are confirmed.

## Database and privacy

Migration 0062 must only be applied after checking the exact production Supabase project, applied migration history and backup/restore readiness. No database was connected or changed during this implementation. It adds tables and nullable metadata only. Existing public job photos are left intact for compatibility; newly extracted video evidence is stored in the private frame bucket and is not added to the public job-photo list. Signed preview access for private frame review is still future work.

## Test record

- `npm run typecheck`: passed after the implementation changes.
- `npm run build`: passed, including Next.js compilation, lint/type validation and static page generation. Existing repository lint warnings remain.
- `npm run test:mcp`: passed, 15 test files and 94 tests.
- iPhone Safari, iPad, Android Chrome, desktop browser, long-duration camera capture, network switching, refresh recovery, expired TUS sessions, Storage outages and worker failure have not been exercised on physical devices or against the target Supabase project. These remain release acceptance checks, not passed tests.
- No real customer media was uploaded to a provider, and no production deployment or database migration was performed.

## Demonstration

1. Confirm a non-production Supabase project has migration 0062 applied and `survey-videos` is private with the authenticated insert/select policies from the migration.
2. Set the server environment variables above and run `npm run dev`.
3. Sign in, open a test job, and choose **Video Survey**.
4. Record a short clip or import a non-sensitive sample. Interrupt the network during transfer, reconnect, and press the retry button; compare the displayed byte count and confirm the manifest reaches `uploaded`.
5. Press **Process** and navigate away. The worker runs every five minutes. Return to the same job’s Video Survey screen to restore processing status and inspect the survey draft after completion.
6. Confirm generated frame objects are in private `survey-frames` and do not appear as newly created public job photos.

## Deployment and rollback

Deploy only after staging migration and worker verification. Configure the secret values in Vercel before enabling the worker cron. If the worker fails, set `SURVEY_WORKER_TOKEN` absent to make the worker return unauthorized, then revert the application deployment. Keep migration 0062 and its tables in place during rollback; the old application ignores them. Do not remove or privatize the legacy `job-photos` bucket as part of this rollback.

## Remaining limitations

- Physical-device validation is required for 5/15/30 minute capture, especially Safari storage quota and media format behavior.
- Browser storage can be evicted or exhausted; the app warns and surfaces write failures, but the browser cannot guarantee recovery after OS termination or storage eviction.
- A recovered upload requires the saved local media to still exist. Upload-session expiration and same-path collision behavior should be verified in staging.
- Processing currently handles all clips in one bounded worker execution. Large multi-clip jobs can exceed the configured Vercel function runtime and will retry; completed clips are reused, but an interrupted in-progress clip may need another source download.
- Private evidence display with short-lived signed URLs, admin-only Gemini comparison UI, Gemini Files API lifecycle, provider cost logging and expert roofing benchmark remain unimplemented and disabled.
