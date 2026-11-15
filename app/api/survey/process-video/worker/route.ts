import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { POST as processVideo } from "@/app/api/survey/process-video/route";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (process.env.DURABLE_VIDEO_SURVEYS_ENABLED !== "true") return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  const cronSecret = process.env.CRON_SECRET;
  const workerToken = process.env.SURVEY_WORKER_TOKEN;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}` || !workerToken) {
    return NextResponse.json({ ok: false, error: "Worker is not configured or authorized." }, { status: 401 });
  }

  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const { data: tasks, error } = await supabase.from("survey_video_processing_jobs")
    .select("id,job_id,survey_id,video_inputs,state,attempt_count,max_attempts,started_at")
    .in("state", ["queued", "recoverable"])
    .lte("next_attempt_at", now)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  let task = tasks?.[0];
  if (!task) {
    const staleBefore = new Date(Date.now() - 10 * 60_000).toISOString();
    const stale = await supabase.from("survey_video_processing_jobs")
      .select("id,job_id,survey_id,video_inputs,state,attempt_count,max_attempts,started_at")
      .eq("state", "running").lt("started_at", staleBefore).order("started_at", { ascending: true }).limit(1);
    if (stale.error) return NextResponse.json({ ok: false, error: stale.error.message }, { status: 500 });
    task = stale.data?.[0];
  }
  if (!task) return NextResponse.json({ ok: true, processed: false });

  const attempt = Number(task.attempt_count || 0) + 1;
  if (Number(task.attempt_count || 0) >= Number(task.max_attempts || 3)) {
    const message = "Processing retry limit reached after an interrupted worker attempt.";
    await supabase.from("survey_video_processing_jobs").update({ state: "failed", error_message: message, updated_at: now }).eq("id", task.id).eq("state", task.state);
    if (task.survey_id) await supabase.from("surveys").update({ processing_status: "failed", processing_error: message }).eq("id", task.survey_id);
    return NextResponse.json({ ok: false, processed: true, processingJobId: task.id, error: message }, { status: 500 });
  }
  let claimQuery = supabase.from("survey_video_processing_jobs").update({
    state: "running", attempt_count: attempt, started_at: now, updated_at: now, error_message: null
  }).eq("id", task.id).eq("state", task.state);
  if (task.state === "running") claimQuery = claimQuery.eq("started_at", task.started_at);
  const claimed = await claimQuery.select("id").maybeSingle();
  if (claimed.error || !claimed.data) return NextResponse.json({ ok: true, processed: false, reason: "Another worker claimed the task." });

  try {
    const response = await processVideo(new Request("https://internal.invalid/api/survey/process-video", {
      method: "POST",
      headers: { "content-type": "application/json", "x-survey-worker-token": workerToken, "x-survey-processing-job": task.id },
      body: JSON.stringify({ jobId: task.job_id, videos: task.video_inputs })
    }));
    const result = await response.json().catch(() => null) as { ok?: boolean; error?: string } | null;
    if (!response.ok || !result?.ok) throw new Error(result?.error || `Video processing returned ${response.status}.`);
    return NextResponse.json({ ok: true, processed: true, processingJobId: task.id, attempt });
  } catch (workerError) {
    const message = workerError instanceof Error ? workerError.message : "Video processing failed.";
    const exhausted = attempt >= Number(task.max_attempts || 3);
    const retryAt = new Date(Date.now() + Math.min(60, 2 ** attempt) * 60_000).toISOString();
    await supabase.from("survey_video_processing_jobs").update({
      state: exhausted ? "failed" : "recoverable",
      error_message: message,
      next_attempt_at: retryAt,
      updated_at: new Date().toISOString()
    }).eq("id", task.id);
    if (exhausted && task.survey_id) await supabase.from("surveys").update({ processing_status: "failed", processing_error: message }).eq("id", task.survey_id);
    return NextResponse.json({ ok: false, processed: true, processingJobId: task.id, attempt, error: message, recoverable: !exhausted }, { status: 500 });
  }
}
