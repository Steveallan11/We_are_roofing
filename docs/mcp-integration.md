# ChatGPT MCP integration

## Job materials and supplier prices

`get_job_materials` lists the materials for a job, including IDs, update
timestamps and any saved supplier evidence. `add_job_material` adds a line;
`update_job_material` edits selected fields; and `remove_job_material` removes
one line. Updates and removals require the timestamp from the latest list and
are rejected if another edit has already changed the line. Each job is resolved
inside the authenticated MCP workspace. These tools also power the OS assistant.

`search_material_prices` uses Exa to find web pages and OpenCode to compare the results.
Exa is asked to live-crawl page highlights because prices can change; pages
without readable content are omitted. A live crawl does not itself confirm a
price, stock, pack size, VAT or delivery terms.
It returns research and clickable citations, not an automatically confirmed
price. Check the supplier page, exact specification, pack size, VAT, delivery
and availability before updating a line. Unit cost is GBP per material-list unit
excluding VAT. Store the source URL, supplier name, checked timestamp and the
price basis when applying a checked price. Changing the product, unit or price
without new evidence clears the old source. The job materials page offers the
same search and an explicit apply step. Search queries are sent to Exa, so use
product details rather than private customer information.

Apply migration `0063_material_price_evidence.sql` before using these features.
`OPENCODE_API_KEY` and `EXA_API_KEY` must be configured for online search;
optionally set `OPENCODE_PRICE_MODEL` for material research. The OS assistant
uses `OPENCODE_MODEL` and the same OpenCode key; choose a paid Chat Completions
model with tool-calling support.
Quote generation, quote wording and survey-report email drafting also use this
OpenCode model. Receipt and document analysis, survey vision and audio
transcription still have separate OpenAI integrations; setting an OpenCode key
does not switch those features.
Once the updated application is deployed, refresh the ChatGPT app's tool list.
Existing materials are kept when regenerating quotes or applying a survey;
survey-generated rows that have not been edited are replaced on re-import.

The application exposes a stateless Streamable HTTP MCP endpoint at `POST /mcp`.

## Current scope

The integration includes these core read tools (alongside the materials,
finance, survey, task and quote tools registered by the server):

- `get_jobs`
- `get_job_detail`
- `search_customers`
- `get_customer_jobs`
- `get_quotes`
- `get_pipeline_summary`
- `get_overdue_items`

It also exposes these guarded write tools:

- `create_job`
- `move_job_pipeline`
- `append_job_note`
- `set_job_followup`
- `archive_job`
- `draft_customer_email`
- `send_customer_email_draft`

The read tool `list_literature` lets ChatGPT discover valid attachment names before
drafting an email.

Every tool is annotated with its actual read-only, destructive, idempotent, and
open-world behaviour. `archive_job` is marked destructive and requires
`confirmed: true` after explicit user confirmation. It archives rather than
deletes the job. `send_customer_email_draft` can only send a persisted draft and
requires `confirmed: true` after the exact recipient, subject, body, and
attachments have been reviewed. Deletion, note replacement, and direct
unreviewed sending are not exposed.

## Authentication

Requests must include either the private MCP bearer token or a Supabase user
access token:

```http
Authorization: Bearer <access-token>
```

For the private owner connection, the endpoint compares the token against the
server-only `MCP_BEARER_TOKEN` using a timing-safe comparison. This is suitable
for a private Codex/ChatGPT desktop connection that supports static bearer
credentials.

For interactive user access, Supabase Auth acts as the OAuth 2.1 authorization
server. ChatGPT discovers it through `/.well-known/oauth-protected-resource`,
registers dynamically, and uses the authorization-code flow with PKCE. The
consent screen lives at `/oauth/consent` and makes the requested identity scopes
and business read/write access explicit.

The endpoint validates the resulting Supabase access token on every request.
Access is then restricted to the email configured in
`MVP_ADMIN_EMAIL` (falling back to `NEXT_PUBLIC_MVP_ADMIN_EMAIL`). If neither
value is configured, Supabase-token access is denied.

The Supabase service-role key is never accepted from the MCP client and must
remain server-only.

## Connecting ChatGPT

1. In ChatGPT developer mode, add
   `https://we-are-roofing-roofiq.vercel.app/mcp` as a custom app.
2. Complete the Supabase login and approve the access request with the configured
   administrator account.
3. Refresh the app so ChatGPT scans the current tool descriptors.
4. Test read tools first, then test each write tool against a non-critical job.

Supabase OAuth Server and dynamic client registration must remain enabled. Its
Site URL must remain the production application origin so authorization requests
return to `/oauth/consent`.

## Communication safety

Drafting and sending are separate operations. Sending is annotated as destructive
and open-world because it contacts an external recipient. The server also rejects
an unconfirmed send, refuses to resend a completed draft, and resolves the saved
recipient and attachments from the database rather than accepting them again at
send time. Deletion remains unavailable through MCP.
