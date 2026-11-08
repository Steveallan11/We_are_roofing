# Phase 1 work package — shared document bucket

## Status and scope

Implemented locally for review; not deployed or verified against Supabase staging or production. This work addresses the conflicting `job-documents` visibility requests identified in Phase 0. The unfinished video-survey branch remains separate and unreviewed by these tests. No SQL migration or production configuration change is included.

## Technical plan and behavior

The existing knowledge upload endpoints made `job-documents` public; customer document, quote and invoice paths used the same bucket privately. The helper could flip the entire bucket each time a conflicting route ran.

- Refuse attempts to make `job-documents` public. For existing `job-documents` buckets whose visibility does not match the required private setting, return an error without changing the bucket. Missing buckets may still be created private. Other buckets retain their existing behavior.
- Store newly uploaded knowledge attachments in `job-documents` only when `KNOWLEDGE_PRIVATE_UPLOADS_ENABLED=true`. The default is off; when off, knowledge file uploads return an unavailable response. Text-only knowledge examples continue to work.
- Store a stable application URL for a new knowledge file. It checks the existing authenticated-session gate and a restricted knowledge path, then redirects to a 60-second signed Storage URL with a private/no-store response. New file names contain a random ID and uploads disallow overwrite.
- Existing records and public URLs are not rewritten; previously shared URLs may already fail while their bucket is private and require a separate compatibility and exposure assessment. No existing objects are moved or deleted.

## Risks and limits

- The application's current `requireAdminApi` validates a Supabase session but does not yet enforce roofing membership or per-business authorization. A signed-in user of the shared Supabase project may therefore be able to access a knowledge path if known. Do not enable this feature for broader access until the team/business boundary has been designed and tested.
- A signed link remains usable for its 60-second lifetime by anyone holding it. No customer evidence or real customer media was used for testing.
- If the existing `job-documents` bucket is public, document upload and generation paths that require it private will now fail instead of silently changing its visibility. Investigate the reason and all consumers before any deliberate privacy change.
- The default-off flag temporarily disables knowledge **file** uploads until configured; explain this to operators before rollout. Historical URL consumers or external integrations may assume public source URLs; verify them in staging. Existing links are not converted by this change.
- Supabase preview isolation, media/database backups and an isolated restore rehearsal remain prerequisites for any stateful preview or rollout. The public test domain situation and intentionally shared Luminary test project have been acknowledged by the owner; they do not constitute evidence of tenant isolation.

## Acceptance and release checklist

1. Run focused tests, full existing tests, lint, typecheck and build in an isolated checkout without production credentials. Verify the feature-off, private-bucket, public-mismatch, authenticated and anonymous cases.
2. In an isolated staging project with synthetic files, enable `KNOWLEDGE_PRIVATE_UPLOADS_ENABLED=true`; exercise both knowledge upload screens, newly generated source links, expiry, document upload, quote/invoice PDF generation and existing historical records. Verify bucket visibility before and after each operation, with unrelated-user access tests. Inspect the UI and error states on mobile and desktop.
3. Confirm database and media backup and isolated restore procedures, preview configuration and current environment flags. Obtain explicit approval before production deployment.
4. To disable new knowledge file uploads, set `KNOWLEDGE_PRIVATE_UPLOADS_ENABLED=false` and deploy the configuration to the relevant environment; manual text entries remain available. To roll back code, deploy the previously approved version only after reviewing the risk that its knowledge-upload endpoints can set the whole shared bucket public. A code rollback does not undo a bucket configuration change or restore files. Never switch a bucket public merely to make old links work.

## Changed files

`lib/storage.ts`, `lib/knowledge-files.ts`, `app/api/admin/knowledge/bulk-upload/route.ts`, `app/api/admin/knowledge/examples/route.ts`, `app/api/admin/knowledge/file/route.ts`, `.env.example`, and `tests/security/knowledgeFiles.test.ts`.

## Verification record

- The full suite passed in the isolated copy: 17 files and 100 tests. This run preceded the final change adding collision-resistant upload names and a fifth focused test.
- After that change, the focused security suite passed all 5 tests. It covers both disabled upload paths, private upload/link behavior, bucket visibility guards, authentication and path restriction.
- Standalone typecheck passed and lint passed with 116 existing warnings before the final filename-only change; the final build repeats Next.js lint and type checks.
- Final `npm run build` passed (exit 0), including compilation, Next.js lint/type validation and 81 static pages. It ran on Node 22 in the isolated copy; the Vercel project uses Node 24.
- No interface components changed. Source inspection confirms the existing knowledge screen displays API errors, but no authenticated browser or mobile inspection has been completed. Staging and live Storage behavior have not been verified.
