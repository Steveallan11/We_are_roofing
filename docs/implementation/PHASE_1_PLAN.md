# Phase 1 plan — security and media architecture

Status: **plan only; not approved or implemented**. The master directive's phase numbering takes precedence over the older audit's proposed numbering. Start only after the Phase 0 findings have been reviewed. Preserve the unrelated, uncommitted video-survey work already in the checkout; its presence is not evidence of approval, deployment or database application.

## Entry gates

1. Production deployment's browser bundle identifies Luminary (`mkttjtltxownxsfqhucr`, London, Free plan); independently confirm server configuration, and establish whether preview uses a separate non-production project and service-role configuration before any preview test with writes. The project also hosts another application's tables; include its owner in access and recovery decisions.
2. Obtain read-only migration history and compare every applied version and checksum, where available, against the committed migration files. Investigate drift, missing version records and the untracked 0062; do not apply or prepare a migration against an unverified target.
3. The dashboard says the Free project has no provider backups. Establish and verify suitable independent backup, recovery point, retention, Storage coverage and restore permissions; rehearse restoration to an isolated project and record recovery time and validation. Name an operator and approver.
4. Inventory live bucket privacy, policies, data owners, shared public links, application consumers, service-role endpoints and role/business boundaries. Do not assume local SQL represents deployed policies. Agree supported single-business/team access before expanding access.
5. Review the pre-existing uncommitted video implementation separately, including 0062, worker scheduling, provider controls, idempotency and policies. Reconcile it with this roadmap before deciding whether any part can be reused.
6. Triage the public domain's observed parking response and shared-project authorization findings. See `PHASE_0_FOLLOW_UP.md`; neither Vercel alias metadata nor a generic HTTP 200 proves the application is reachable.

## Reviewable work packages

### 1. Inventory and threat model

Map each photo, frame, video, document and report from capture through persistence, reads, delivery, retention and deletion. Identify bucket-level and object-level exposure, cross-job and cross-business authorization, service-role bypass, public customer links and existing API consumers. Determine whether knowledge uploads share the `job-documents` bucket with customer files. Produce a staged compatibility and retention decision, with ownership and acceptance criteria. No bucket setting changes in this package.

### 2. Access boundary and private reads

Design a single authorization rule for job/business membership and every server-side access path, including privileged clients; specify narrowly scoped, short-lived signed URLs and refresh behavior. Deny by default and avoid leaking paths or keys. Add an off-by-default flag and isolated automated tests for anonymous, authorized, unrelated-user, expired-link and cross-business cases. Start with an additive, non-disruptive path for new media and verify on isolated staging. Security-sensitive choices must be reviewed before enabling wider team access.

### 3. Existing evidence compatibility

Inventory existing object references and externally shared links; plan a reversible transition for existing evidence with a staged consumer migration and explicit decision on previously shared URLs. Verify customer quote/document and historical job views before changing any bucket or URL behavior. A flag rollback must restore application behavior; changing a bucket back to public may expose customer data and requires an explicit security decision. Do not bulk-delete, move or overwrite records.

### 4. Media lifecycle design

Specify originals and derivative ownership, content validation, size limits, upload confirmation, durable states, retention, deletion, audit events and failure recovery. Define a future resumable upload/worker contract and review quotas and costs without implementing the Phase 5 processing system here. No customer media may be sent to a new AI provider before data-handling approval.

### 5. Staging validation and release recommendation

Test with synthetic media and isolated credentials. Verify mobile and desktop display, uploads, signed-URL expiry, permissions, existing job photos, customer-facing documents, quote acceptance and finance regressions. Inspect accessibility and UI states. Produce evidence, operational runbook, monitoring, feature-disable and rollback steps, and a reviewed production release proposal. Preview/staging success is not production verification; production deployment requires explicit approval.

## Migration and recovery protocol for any later approved change

- Document the target project, exact migration set, dependencies, expected row counts and preconditions before writing or applying SQL. Use additive, backward-compatible changes; preserve all existing records and API consumers.
- Rehearse on a representative isolated copy. Capture backup/restore evidence and baseline counts and permissions; check migration history before and after, test both old and new readers, and record a stop/go owner.
- Disable the flag and stop related workers on failure. Prefer forward fixes or a reviewed restore to an isolated project followed by controlled recovery. Never restore over production or run destructive SQL without explicit approval. Test the procedure; do not claim that a Vercel deployment rollback reverses database or Storage changes.

## Exit criteria

Phase 1 is complete only after the agreed access model and media path are validated in staging, privacy and compatibility tests pass, a restore/recovery rehearsal is evidenced, the release/disable procedure is reviewed, and outstanding risks have owners. Production rollout remains a separate approval and verification step.
