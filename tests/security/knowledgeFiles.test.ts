import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminApi: vi.fn(),
  getBusiness: vi.fn(),
  getBucket: vi.fn(),
  createBucket: vi.fn(),
  updateBucket: vi.fn(),
  upload: vi.fn(),
  createSignedUrl: vi.fn(),
  parseKnowledgeUpload: vi.fn()
}));

vi.mock("@/lib/auth", () => ({ requireAdminApi: mocks.requireAdminApi }));
vi.mock("@/lib/data", () => ({ getBusiness: mocks.getBusiness }));
vi.mock("@/lib/workflows", () => ({ canPersistToSupabase: () => true }));
vi.mock("@/lib/knowledge-upload", () => ({ parseKnowledgeUpload: mocks.parseKnowledgeUpload, createSourceRecordId: vi.fn() }));
vi.mock("@/lib/knowledge-sync", () => ({ syncHistoricalQuotesToKnowledgeBase: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    storage: {
      getBucket: mocks.getBucket,
      createBucket: mocks.createBucket,
      updateBucket: mocks.updateBucket,
      from: () => ({ upload: mocks.upload, createSignedUrl: mocks.createSignedUrl })
    }
  })
}));

import { POST as bulkUpload } from "@/app/api/admin/knowledge/bulk-upload/route";
import { POST as createExample } from "@/app/api/admin/knowledge/examples/route";
import { GET as openKnowledgeFile } from "@/app/api/admin/knowledge/file/route";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ensurePrivateStorageBucket, ensurePublicStorageBucket, JOB_DOCUMENTS_BUCKET } from "@/lib/storage";

function uploadRequest() {
  const form = new FormData();
  form.append("files", new File(["test"], "quote.txt", { type: "text/plain" }));
  return new Request("https://test.example/api/admin/knowledge/bulk-upload", { method: "POST", body: form });
}

describe("private knowledge files", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("KNOWLEDGE_PRIVATE_UPLOADS_ENABLED", "false");
    mocks.requireAdminApi.mockResolvedValue({ ok: true, session: { user: { id: "test-user" } } });
    mocks.getBusiness.mockResolvedValue({ id: "business" });
    mocks.getBucket.mockResolvedValue({ data: { public: false }, error: null });
    mocks.createBucket.mockResolvedValue({ error: null });
    mocks.upload.mockResolvedValue({ error: null });
    mocks.parseKnowledgeUpload.mockResolvedValue({ records: [], warning: undefined });
    mocks.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://storage.example/signed" }, error: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("never makes the shared document bucket public or automatically changes its visibility", async () => {
    const supabase = createSupabaseAdminClient();
    expect((await ensurePublicStorageBucket(supabase, JOB_DOCUMENTS_BUCKET)).ok).toBe(false);
    mocks.getBucket.mockResolvedValue({ data: { public: true }, error: null });
    expect((await ensurePrivateStorageBucket(supabase, JOB_DOCUMENTS_BUCKET)).ok).toBe(false);
    expect(mocks.updateBucket).not.toHaveBeenCalled();
    expect(mocks.createBucket).not.toHaveBeenCalled();
  });

  it("keeps file uploads disabled until the feature is enabled", async () => {
    const response = await bulkUpload(uploadRequest());
    expect(response.status).toBe(503);
    expect(mocks.getBucket).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("also blocks disabled example attachments before changing storage", async () => {
    const form = new FormData();
    form.append("title", "Example");
    form.append("file", new File(["test"], "quote.txt"));
    const response = await createExample(new Request("https://test.example/api/admin/knowledge/examples", { method: "POST", body: form }));
    expect(response.status).toBe(503);
    expect(mocks.getBucket).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("uploads into a private bucket and returns an authenticated application link", async () => {
    vi.stubEnv("KNOWLEDGE_PRIVATE_UPLOADS_ENABLED", "true");
    const response = await bulkUpload(uploadRequest());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.results[0].uploaded_url).toMatch(/^https:\/\/test\.example\/api\/admin\/knowledge\/file\?path=/);
    expect(mocks.upload).toHaveBeenCalledOnce();
    expect(mocks.updateBucket).not.toHaveBeenCalled();
  });

  it("requires authentication and restricts signed links to knowledge paths", async () => {
    mocks.requireAdminApi.mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 401 }) });
    const unauthed = await openKnowledgeFile(new Request("https://test.example/api/admin/knowledge/file?path=knowledge%2F123-file.pdf"));
    expect(unauthed.status).toBe(401);
    const invalid = await openKnowledgeFile(new Request("https://test.example/api/admin/knowledge/file?path=jobs%2Fprivate.pdf"));
    expect(invalid.status).toBe(400);
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
    const valid = await openKnowledgeFile(new Request("https://test.example/api/admin/knowledge/file?path=knowledge%2Fuploads%2F123-file.pdf"));
    expect(valid.status).toBe(307);
    expect(valid.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.createSignedUrl).toHaveBeenCalledWith("knowledge/uploads/123-file.pdf", 60);
  });
});
