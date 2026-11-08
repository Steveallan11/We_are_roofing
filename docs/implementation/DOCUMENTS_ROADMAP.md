# Editable, AI-assisted documents — product requirements

Recorded 2 November 2026 from the product owner's direction. This document adds requirements to the existing roadmap; it is not an implementation or release approval. Follow the master directive's phased, additive approach and preserve existing documents, quotation versions, finance records and customer-facing workflows.

An internal, disabled-by-default draft editor increment has since been added locally. See `STRUCTURED_ROOF_REPORT_INCREMENT.md` for its limited scope and release gates; the wider outcomes and approval/versioning requirements below remain unfinished.

## Required outcomes

- Produce a structured, editable roof report from a detailed survey or an AI-assisted video survey, using the existing customer, job, survey and evidence records.
- Make business documents AI-creatable, editable and customisable, including appropriate reports, quotations, invoices, handover and warranty documents. The existing quote engine and financial rules remain authoritative; AI assists with document content rather than independently deciding amounts, financial treatment, guarantees or contractual terms.
- Provide editable sections and business-approved templates, with user control over wording, layout, branding, evidence selection and output. Support preview and explicit human approval before customer-facing release.
- Keep AI-generated material as a suggestion until reviewed. Retain links to the source survey, evidence and, where available, media timestamp or transcript segment. Unobserved defects and unknown measurements must remain unknown; the system must not fabricate measurements, quantities, prices or promises.

## Phased design direction

1. **Current workspace and Quick Quote:** preserve existing routes and records; make the three entry paths understandable. Implement a no-survey quote separately without inventing survey findings.
2. **Survey and evidence:** add structured areas, findings and traceable evidence alongside the existing survey model. Reliable media processing and human review precede any claim that a report is evidence-grounded.
3. **Roof report:** propose a structured draft with sections for property/job context, inspected areas, observations, evidence, measurements with units and uncertainty, recommended work, limitations and further inspection. Let the surveyor edit, approve, reject or omit content and choose evidence for the customer version. Support preview and versioning; preserve previous reports and source associations.
4. **Wider documents:** inventory existing document generators, records, templates, customer links and approval/finance rules before designing a shared editable layer. Integrate existing quote, invoice and handover systems rather than replacing them. Financial values, approved wording and existing document history remain protected.
5. **Validation and controlled release:** use synthetic or approved media, test supported document types, links, versions, permissions, rendering, AI failures, human edits, business terms and backward compatibility. Release behind flags via isolated staging; production deployment requires explicit approval.

## Open design decisions

Document ownership and roles; which document types support which editable fields; template and branding controls; report versions versus source survey revisions; evidence access and retention; PDF/export formats; approval and audit events; and the rules for preserving existing customer-facing links. These decisions require product and security review before implementation.
