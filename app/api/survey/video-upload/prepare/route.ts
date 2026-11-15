import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ensurePrivateStorageBucket, SURVEY_VIDEOS_BUCKET } from "@/lib/storage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (process.env.DURABLE_VIDEO_SURVEYS_ENABLED !== "true") return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null) as { jobId?: unknown; mediaId?: unknown; storagePath?: unknown; fileName?: unknown; fileSizeBytes?: unknown; durationSec?: unknown } | null;
  const jobId = typeof body?.jobId === "string" ? body.jobId : "";
  if (!jobId) return NextResponse.json({ ok: false, error: "Job id is required." }, { status: 400 });
  const supabase = createSupabaseAdminClient();
  const { data: job, error: jobError } = await supabase.from("jobs").select("id").eq("id", jobId).maybeSingle();
  if (jobError || !job) return NextResponse.json({ ok: false, error: "Job not found." }, { status: 404 });
  const bucket = await ensurePrivateStorageBucket(supabase, SURVEY_VIDEOS_BUCKET);
  if (!bucket.ok) return NextResponse.json({ ok: false, error: bucket.error }, { status: 503 });
  if (body?.mediaId) {
    if (typeof body.mediaId !== "string" || typeof body.storagePath !== "string" || !body.storagePath.startsWith(`surveys/${jobId}/`) ||
      typeof body.fileName !== "string" || !Number.isSafeInteger(Number(body.fileSizeBytes)) || Number(body.fileSizeBytes) <= 0) {
      return NextResponse.json({ ok: false, error: "Upload metadata is invalid." }, { status: 400 });
    }
    const { error } = await supabase.from("survey_video_uploads").upsert({
      id: body.mediaId, job_id: jobId, storage_path: body.storagePath, file_name: body.fileName,
      file_size_bytes: Number(body.fileSizeBytes), duration_sec: Number.isFinite(Number(body.durationSec)) ? Number(body.durationSec) : null,
      state: "uploading", error_message: null, created_by: auth.session.user.id, updated_at: new Date().toISOString()
    }, { onConflict: "id" });
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: Request) {
  if (process.env.DURABLE_VIDEO_SURVEYS_ENABLED !== "true") return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null) as { mediaId?: unknown; state?: unknown; error?: unknown } | null;
  if (typeof body?.mediaId !== "string" || !["uploaded", "failed"].includes(String(body.state))) {
    return NextResponse.json({ ok: false, error: "Upload state is invalid." }, { status: 400 });
  }
  const supabase = createSupabaseAdminClient();
  const state = String(body.state);
  const { error } = await supabase.from("survey_video_uploads").update({
    state, error_message: state === "failed" ? String(body.error || "Upload failed.") : null,
    updated_at: new Date().toISOString(), completed_at: state === "uploaded" ? new Date().toISOString() : null
  }).eq("id", body.mediaId);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
