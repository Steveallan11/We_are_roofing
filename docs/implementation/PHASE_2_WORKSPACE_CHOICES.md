# Phase 2 work package — job workspace choices

## Status and scope

Implemented locally behind `JOB_WORKFLOW_CHOICES_ENABLED=true`; the flag defaults to off. No deployment, database migration or change to production data has been performed. This is a small first workspace change, not completion of Phase 2 or a Quick Quote implementation.

## Behavior

The job overview can show links to the existing detailed survey, video survey and quote workspace for the current job. It explains that first-draft quote creation currently needs a saved survey and that no-survey Quick Quote is not yet available. Where a quote already exists, the panel offers quote review. The quote tab no longer describes its existing route as manual quote creation, because the current editor cannot create a first quote without a survey-generated draft.

The panel reuses existing routes and current job data. It does not generate quotes, change pricing, process video, create records or alter job status. Existing navigation remains available.

## User experience and verification

The isolated component preview used synthetic job IDs and no Supabase credentials. Its desktop and 390 px mobile layouts were visually inspected. The visual check revealed white headings on the app's light theme; the component was corrected to use existing theme-aware text tokens. Automated rendering checks cover the job-specific links, saved-survey state and existing-quote state.

The actual job route redirected to sign-in in the isolated environment because no Supabase credentials were supplied. The synthetic component preview does not establish authenticated navigation, survey capture, video upload, AI analysis or quote generation. The no-credentials preview also logged a pre-existing assistant-status error because Supabase configuration was absent.

Automated checks in an isolated copy on Node 22: 18 test files and 104 tests passed, including three workspace rendering tests; this run preceded the final text-only change from “Create from survey” to “Open survey”. Standalone typecheck passed and lint reported 0 errors and 116 existing warnings. The final production build passed, including lint, type validation and 81 static pages. The Vercel project uses Node 24.

## Release and rollback

Preview with an isolated project and synthetic records before release, including desktop and mobile, with and without existing surveys and quotes. Review navigation and accessibility. The current checkout also contains pre-existing, uncommitted video-survey and document-bucket work; isolate the intended change before any preview or production build so those changes and migration 0062 are not accidentally included. Enable the flag only in the intended preview environment; obtain explicit approval before production deployment. To hide the panel, set `JOB_WORKFLOW_CHOICES_ENABLED=false` and redeploy the relevant environment as required by the hosting configuration. The corrected quote-tab wording is independent of the flag; revert the code to restore it. No migration rollback applies.

## Files changed

`components/jobs/JobWorkflowChoices.tsx`, `components/jobs/JobDetailView.tsx`, `app/jobs/[jobId]/page.tsx`, `.env.example`, and `tests/jobs/workflowChoices.test.tsx`.

## Next steps

Implement a real Quick Quote route as a separate work package using the existing job and quotation records and pricing rules, with unknown measurements and scope visible. Complete staging and the previously deferred media/security work before releasing features that rely on them. See `DOCUMENTS_ROADMAP.md` for the later AI-assisted structured roof-report and editable-document requirements.
