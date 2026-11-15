import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ legacy: vi.fn(), canPersist: vi.fn() }));
vi.mock("@/lib/survey/legacyVideoProcess", () => ({ legacyVideoProcess: mocks.legacy }));
vi.mock("@/lib/workflows", () => ({ canPersistToSupabase: mocks.canPersist }));

import { POST as processVideo } from "@/app/api/survey/process-video/route";
import { GET as runWorker } from "@/app/api/survey/process-video/worker/route";
import { PATCH as completeUpload, POST as prepareUpload } from "@/app/api/survey/video-upload/prepare/route";

const request = () => new Request("http://localhost/api/survey/process-video", { method: "POST" });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("durable video release gate", () => {
  it("keeps the existing processing handler when the flag is absent", async () => {
    vi.stubEnv("DURABLE_VIDEO_SURVEYS_ENABLED", "");
    mocks.legacy.mockResolvedValue(new Response("legacy handler", { status: 202 }));
    const response = await processVideo(request());
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("legacy handler");
    expect(mocks.legacy).toHaveBeenCalledOnce();
    expect(mocks.canPersist).not.toHaveBeenCalled();
  });

  it("does not expose the worker or new upload endpoints while disabled", async () => {
    vi.stubEnv("DURABLE_VIDEO_SURVEYS_ENABLED", "false");
    expect((await runWorker(new Request("http://localhost/worker"))).status).toBe(404);
    expect((await prepareUpload(request())).status).toBe(404);
    expect((await completeUpload(request())).status).toBe(404);
  });

  it("uses the durable path only when explicitly enabled", async () => {
    vi.stubEnv("DURABLE_VIDEO_SURVEYS_ENABLED", "true");
    mocks.canPersist.mockReturnValue(false);
    const response = await processVideo(request());
    expect((await response.json()).message).toBe("Video survey preview completed.");
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
});
