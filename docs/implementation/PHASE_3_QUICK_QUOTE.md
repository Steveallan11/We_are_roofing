# Quick Quote: first manual draft work package

## Scope and status

Implemented locally behind the server-side `QUICK_QUOTE_ENABLED` flag, which defaults to false. The job workflow panel is separately controlled by `JOB_WORKFLOW_CHOICES_ENABLED`. No migration, deployment, production data change, or real customer quotation was made. This is a development increment, not a production-ready or end-to-end verified release.

When enabled in an isolated test environment, the quote page offers a manual draft for the existing job without requiring a survey. It inserts an empty version-one quote when the job has no saved quote. It does not generate wording, measurements, terms, guarantees, or prices; users enter those in the existing quote editor. Creation does not change the job status or create documents. Existing quotes are opened instead of deliberately creating a second quote. A random quote reference avoids the existing count-based reference generator; compatibility with all external consumers remains to be verified.

The editor does not automatically apply rate-card prices to a Quick Quote, and the rate settings' bulk repricing skips it. AI polishing/building and survey takeoff import into a Quick Quote are deliberately unavailable in this increment. A user can explicitly choose the existing rate-card action; staff remain responsible for approving prices and wording. Quote approval checks the saved scope, missing information, and positive, non-provisional prices on each displayed pricing group. Send and acceptance recheck the draft; PDF generation also requires approval. An approved Quick Quote cannot be edited using the normal quote PATCH endpoint. Existing quote types retain their validation rules.

## Changed files

- `app/api/quotes/quick/route.ts`, `lib/quotes/quickQuote.ts`, `components/jobs/QuickQuoteButton.tsx`: gated draft creation and review checks.
- `app/jobs/[jobId]/quote/page.tsx`, `components/jobs/quote-editor.tsx`, `components/jobs/JobWorkflowChoices.tsx`, `components/jobs/JobDetailView.tsx`, `app/jobs/[jobId]/page.tsx`: entry point and existing editor integration.
- `app/api/quotes/[quoteId]/approve/route.ts`, `send/route.ts`, `pdf/route.ts`, `route.ts`, `lib/quotes/acceptQuote.ts`: review and lifecycle safeguards.
- `app/api/quotes/[quoteId]/polish/route.ts`, `app/api/roof-surveys/[surveyId]/apply-to-quote/route.ts`, `app/api/settings/rates/route.ts`: prevent incompatible AI, survey import and automatic repricing paths for Quick Quotes.
- `.env.example`, `tests/quotes/quickQuote.test.ts`, `tests/quotes/quickQuoteGuards.test.ts`, `tests/jobs/workflowChoices.test.tsx`: flags and automated checks.

These files share a working tree with other pre-existing work; this list is not an instruction to deploy all current changes.

## Verification

- An isolated copy with synthetic data and no production environment files ran the complete suite: 118 tests passed. A subsequent focused run passed all 13 Quick Quote, lifecycle-guard and workflow-choice tests, including four additional lifecycle tests.
- TypeScript passed on Node 22 after installing the working tree's locked dependencies in the isolated copy. The changed-file lint check passed with two pre-existing quote-editor hook warnings. The production runtime was previously observed on Node 24, so its build environment still needs verification.
- The Next.js production build passed in the isolated copy on Node 22, with existing application lint warnings. This is a local build, not a deployment or production verification.
- Full-workspace lint did not pass: an unrelated existing `prefer-const` error in `tests/materials/materials.test.ts`, plus 124 warnings, was present in the working tree. That user-owned file was not changed in this work package.
- A synthetic local desktop preview displayed the workflow card and manual draft prompt. The button reached the flagged endpoint and received the expected HTTP 503 because the preview deliberately had no database credentials. A successful save and mobile layout have not been visually verified.
- Automated tests mock the database and external actions; they do not establish tenant isolation, database transactions, real document rendering or end-to-end customer behaviour. Production and staging verification have not been performed.

## Risks and release gates

1. The check for an existing quote followed by insertion is not atomic. Concurrent requests can create duplicate drafts or conflict with another quote-creation route. A database-enforced solution requires reconciled migration state and isolated database testing; do not enable the flag for shared use until this is resolved.
2. Existing authentication only establishes a signed-in user; business isolation has not been verified. The endpoint uses the existing service-role client. Keep the flag disabled until business-scoped authorization is implemented and verified for this and all related routes.
3. Other quote mutation paths, including assistant/MCP, scaffold billing, and background workflows, require a complete lifecycle and concurrency review. Status/version checks in the new paths are not a database-wide lock. Drafts, approval, PDF, acceptance, and post-approval edits must be tested together against a disposable database before release.
4. User-entered pricing and terms are not automatically checked against a business-approved catalogue. A human must verify them. Zero-value lines, free work and provisional prices are intentionally blocked by this initial rule and need a reviewed product decision.
5. The first route only creates a first quote; revisions, conversion between survey and manual quotes, AI document creation, roof reports, autosave, and offline work are future work. Approved Quick Quotes cannot be edited via the normal editor; revision behaviour remains to be designed and tested.
6. The existing quote editor and saved server totals do not necessarily use the same VAT calculation; verify non-default VAT rates in staging before release. Existing data backup, storage privacy and migration-history gates remain unresolved as documented in Phase 0/1.

## Deployment and rollback

Do not enable or deploy this increment until the gates above are addressed and staging acceptance tests pass. Roll back exposure by setting `QUICK_QUOTE_ENABLED=false` and redeploying through the agreed release process. This disables draft creation and hides the entry point; it does not delete existing drafts, and their review checks must remain active. Restoring an earlier application version would remove those safeguards, so review any existing Quick Quotes before reverting code. No database rollback is needed for this work package.

## Next task

Make draft creation atomic and business-scoped, then test the full workflow in an isolated environment with synthetic customers and jobs. Follow with reviewed AI-assisted, editable roof reports and documents as described in `DOCUMENTS_ROADMAP.md`.
