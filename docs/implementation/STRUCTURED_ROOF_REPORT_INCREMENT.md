# Structured roof report — internal draft increment

## Scope and status

An internal, feature-flagged roof report draft editor has been added locally. `STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED` defaults to false; the route returns 404 unless enabled. It requires the existing admin session check and reads an existing job and saved survey. This is a local/staging review increment, not a production release or completion of the editable-documents roadmap. It does not write to Supabase, create or alter a customer document, invoke an AI provider, send email, change a quote, or mark anything approved.

The editor starts with survey observations, condition, measurements, access/safety and recommendations; it leaves unrecorded values and limitations blank. A reviewer can edit or omit each section, select existing job-photo references and see an internal draft preview. Photo references are labels only; media is not embedded or published. The editor warns that AI-derived survey text still requires review and that draft content is not automatically verified against evidence.

The user can download a JSON draft file and import it back for the same job and survey. Validation rejects unknown fields, duplicate sections/evidence, references to other jobs or surveys and evidence not on that job. The file retains the source survey ID and update time and the editor warns if the saved survey has changed or its timestamp is missing. Draft files can contain sensitive site/customer information; users must protect them. The editor warns on browser unload and ordinary in-app link navigation after changes, but browser history navigation has not been comprehensively tested and download is the only implemented persistence.

## Changes

- `lib/documents/structuredRoofReport.ts`: draft shape, initial survey mapping and import validation.
- `components/documents/StructuredRoofReportEditor.tsx`: editable sections, photo selection, internal preview and local file exchange.
- `app/jobs/[jobId]/survey/report/edit/page.tsx`: gated, authenticated editor route with minimal client data.
- `app/jobs/[jobId]/survey/page.tsx`, `.env.example`: gated entry point and disabled-by-default configuration.
- `tests/surveys/structuredRoofReport.test.tsx`, `tests/surveys/structuredRoofReportGate.test.ts`: unknowns, round-trip, cross-job/evidence rejection, internal-only display, feature-gate and authentication-order tests.

## Release gates and remaining work

- Existing server authentication does not establish roofing business membership in the shared Supabase project. Do not enable this feature in production until tenant authorization and data isolation have been designed and tested; the flag is not an authorization boundary.
- No shared persistence, server version history, customer-facing approval, report publishing, branded PDF, section reorder, editable templates, AI generation, evidence image embedding or timestamp-level provenance is implemented. No claim of report approval or production readiness should be made.
- The existing baseline records unresolved backup/restore, staging isolation and migration reconciliation. Resolve those before designing or applying an additive storage migration. The current increment creates no migration and does not touch production data.
- Validate using synthetic jobs and survey data in isolated staging, including mobile layout, keyboard accessibility, navigation-away behaviour, imported file handling and source-change warnings. The browser session was unavailable during this increment; no live visual review was completed. Validate on supported phones before release.
- Keep the feature disabled by setting `STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED=false`; removal of this increment requires no database rollback. Downloaded draft files remain on the user's device and are not removed by changing the flag.
