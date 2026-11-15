import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { requireAdminApi } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ensurePrivateStorageBucket, SURVEY_FRAMES_BUCKET, SURVEY_VIDEOS_BUCKET } from "@/lib/storage";
import { extractFrames, type ExtractedFrame } from "@/lib/survey/frameExtractor";
import { transcribeAudio } from "@/lib/survey/audioExtractor";
import { analyseFramesWithOpenAI, buildReviewOnlyAnalysis } from "@/lib/survey/openaiVision";
import { structureSurvey } from "@/lib/survey/surveyStructurer";
import { canPersistToSupabase } from "@/lib/workflows";
import { legacyVideoProcess } from "@/lib/survey/legacyVideoProcess";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

type StoredVideoInput = {
  storagePath: string;
  label: string;
  fileName?: string;
  fileSizeBytes?: number;
  durationSec?: number;
};

type AdminSupabaseClient = ReturnType<typeof createSupabaseAdminClient>;

export async function POST(request: Request) {
  if (process.env.DURABLE_VIDEO_SURVEYS_ENABLED !== "true") return legacyVideoProcess(request);
  if (!canPersistToSupabase()) {
    return NextResponse.json({ ok: true, message: "Video survey preview completed." });
  }

  const workerToken = process.env.SURVEY_WORKER_TOKEN;
  const workerAuthorized = Boolean(workerToken && request.headers.get("x-survey-worker-token") === workerToken);
  let createdBy: string | null = null;
  if (!workerAuthorized) {
    const auth = await requireAdminApi();
    if (!auth.ok) return auth.response;
    createdBy = auth.session.user.id;
  }

  const supabase = createSupabaseAdminClient();
  const payload = await readVideoPayload(request);

  if (!payload.ok) {
    return NextResponse.json({ ok: false, error: payload.error }, { status: 400 });
  }

  const { jobId, videos } = payload;
  const idempotencyKey = createHash("sha256").update(JSON.stringify(videos.map((video) => video.storagePath).sort())).digest("hex");
  let survey: Record<string, any>;
  let queueJobId: string | null = null;
  if (workerAuthorized) {
    queueJobId = request.headers.get("x-survey-processing-job") || null;
    if (!queueJobId) return NextResponse.json({ ok: false, error: "Missing processing job id." }, { status: 400 });
    const { data: queueJob, error: queueLookupError } = await supabase
      .from("survey_video_processing_jobs").select("id,survey_id,job_id,state").eq("id", queueJobId).single();
    if (queueLookupError || !queueJob || queueJob.job_id !== jobId || !queueJob.survey_id) {
      return NextResponse.json({ ok: false, error: "Processing job could not be verified." }, { status: 404 });
    }
    queueJobId = queueJob.id;
    const foundSurvey = await supabase.from("surveys").select("*").eq("id", queueJob.survey_id).single();
    if (foundSurvey.error || !foundSurvey.data) return NextResponse.json({ ok: false, error: "Queued survey record is unavailable." }, { status: 404 });
    survey = foundSurvey.data;
    await supabase.from("surveys").update({ processing_status: "processing", processing_error: null, updated_at: new Date().toISOString() }).eq("id", survey.id);
  } else {
    const { data: existingJob } = await supabase.from("survey_video_processing_jobs")
      .select("id,survey_id,state").eq("job_id", jobId).eq("idempotency_key", idempotencyKey).maybeSingle();
    if (existingJob) {
      return NextResponse.json({ ok: true, queued: true, processingJobId: existingJob.id, surveyId: existingJob.survey_id, state: existingJob.state }, { status: 202 });
    }
    const { data: createdSurvey, error: createError } = await supabase
      .from("surveys")
      .insert({ job_id: jobId, surveyor_name: "Andrew Bailey", scaffold_required: false,
        problem_observed: "Processing video survey", recommended_works: "Pending analysis",
        survey_type: "Other / Misc", roof_type: "Other", no_photo_confirmation: false,
        source_type: "video", processing_status: "pending" })
      .select("*").single();
    if (createError || !createdSurvey) return NextResponse.json({ ok: false, error: createError?.message ?? "Unable to create survey record." }, { status: 500 });
    survey = createdSurvey;
    const { data: queued, error: queueError } = await supabase.from("survey_video_processing_jobs").insert({
      job_id: jobId, survey_id: survey.id, video_inputs: videos, idempotency_key: idempotencyKey, state: "queued", created_by: createdBy
    }).select("id,state").single();
    if (queueError || !queued) {
      const { data: racedJob } = await supabase.from("survey_video_processing_jobs")
        .select("id,survey_id,state").eq("job_id", jobId).eq("idempotency_key", idempotencyKey).maybeSingle();
      if (racedJob) {
        await supabase.from("surveys").delete().eq("id", survey.id);
        return NextResponse.json({ ok: true, queued: true, processingJobId: racedJob.id, surveyId: racedJob.survey_id, state: racedJob.state }, { status: 202 });
      }
      await supabase.from("surveys").update({ processing_status: "failed", processing_error: queueError?.message || "Unable to queue processing." }).eq("id", survey.id);
      return NextResponse.json({ ok: false, error: queueError?.message || "Unable to queue video processing." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, queued: true, processingJobId: queued.id, surveyId: survey.id, state: "queued" }, { status: 202 });
  }
  if (!survey) return NextResponse.json({ ok: false, error: "Survey record could not be loaded." }, { status: 500 });

  try {
    const [videoBucket, frameBucket] = await Promise.all([
      ensurePrivateStorageBucket(supabase, SURVEY_VIDEOS_BUCKET),
      ensurePrivateStorageBucket(supabase, SURVEY_FRAMES_BUCKET)
    ]);

    const bucketError = [videoBucket, frameBucket].find((result) => !result.ok);
    if (bucketError && !bucketError.ok) {
      throw new Error(bucketError.error);
    }

    const framePaths: string[] = [];
    const allFrames: ExtractedFrame[] = [];
    const transcriptParts: string[] = [];
    const videoFailures: string[] = [];
    const maxFramesPerVideo = videos.length === 1 ? 20 : videos.length === 2 ? 12 : videos.length === 3 ? 8 : 6;

    for (const video of videos) {
      const label = video.label || "Survey video";
      const safeLabel = slugify(label);
      const videoKey = createHash("sha256").update(video.storagePath).digest("hex").slice(0, 12);
      const videoLog: Record<string, unknown> = {
        processing_job_id: queueJobId,
        survey_id: survey.id,
        job_id: jobId,
        storage_path: video.storagePath,
        file_name: video.fileName || null,
        file_size_bytes: video.fileSizeBytes || null,
        duration_sec: video.durationSec || null,
        label,
        status: "processing"
      };

      try {
        if (queueJobId) {
          const prior = await supabase.from("survey_videos").select("frame_paths,transcript,frames_extracted,status")
            .eq("processing_job_id", queueJobId).eq("storage_path", video.storagePath).eq("status", "complete").maybeSingle();
          const priorVideo = prior.data;
          const priorPaths = Array.isArray(priorVideo?.frame_paths) ? priorVideo.frame_paths.map(String) : [];
          if (!prior.error && priorVideo && priorPaths.length > 0) {
            for (const path of priorPaths) {
              const frameDownload = await supabase.storage.from(SURVEY_FRAMES_BUCKET).download(path);
              if (frameDownload.error || !frameDownload.data) throw new Error(frameDownload.error?.message || "A previously extracted private frame could not be restored.");
              const buffer = Buffer.from(await frameDownload.data.arrayBuffer());
              const timestamp = Number(path.match(/-(\d+)s\.jpg$/)?.[1] || 0);
              allFrames.push({ buffer, base64: buffer.toString("base64"), timestamp, filename: path.split("/").at(-1) || path, label, width: null, height: null });
              framePaths.push(path);
            }
            if (priorVideo.transcript) transcriptParts.push(`[${label}]\n${priorVideo.transcript}`);
            await insertSurveyVideoLog(supabase, { ...videoLog, frames_extracted: priorPaths.length, frame_paths: priorPaths, transcript: priorVideo.transcript || null, status: "complete" });
            continue;
          }
        }
        const download = await supabase.storage.from(SURVEY_VIDEOS_BUCKET).download(video.storagePath);
        if (download.error || !download.data) {
          throw new Error(download.error?.message || `Could not download ${label}.`);
        }

        const videoBuffer = Buffer.from(await download.data.arrayBuffer());
        const frames = await extractFrames(videoBuffer, {
          intervalSeconds: 2,
          maxFrames: maxFramesPerVideo,
          surveyId: survey.id,
          label
        });

        for (const [frameIndex, frame] of frames.entries()) {
          const frameStoragePath = `${jobId}/${survey.id}/${safeLabel}-${videoKey}-frame-${frameIndex + 1}-${frame.timestamp}s.jpg`;
          const privateUpload = await supabase.storage.from(SURVEY_FRAMES_BUCKET).upload(frameStoragePath, frame.buffer, {
            contentType: "image/jpeg",
            upsert: true
          });

          if (privateUpload.error) {
            throw new Error(privateUpload.error.message);
          }
          framePaths.push(frameStoragePath);
        }

        allFrames.push(...frames);

        const transcript = await transcribeAudio(videoBuffer);
        if (transcript) {
          transcriptParts.push(`[${label}]\n${transcript}`);
        }

        await insertSurveyVideoLog(supabase, {
          ...videoLog,
          frames_extracted: frames.length,
          frame_paths: framePaths.slice(-frames.length),
          transcript,
          status: "complete"
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : `${label} failed to process.`;
        videoFailures.push(`${label}: ${message}`);
        await insertSurveyVideoLog(supabase, {
          ...videoLog,
          frames_extracted: 0,
          status: "failed",
          error_message: message
        });
      }
    }

    if (allFrames.length === 0) {
      throw new Error(videoFailures[0] || "No usable frames could be extracted from the uploaded videos. Try clearer videos or a different file format.");
    }

    const { data: jobContext } = await supabase
      .from("jobs")
      .select("job_title, property_address, customers(full_name)")
      .eq("id", jobId)
      .maybeSingle();

    const transcript = transcriptParts.join("\n\n---\n\n");
    const customer = Array.isArray(jobContext?.customers) ? jobContext.customers[0] : jobContext?.customers;
    const analysis = await analyseFramesWithOpenAI(allFrames, transcript, {
      jobTitle: jobContext?.job_title,
      propertyAddress: jobContext?.property_address,
      customerName: customer?.full_name,
      multiVideo: videos.length > 1,
      videoLabels: videos.map((video) => video.label)
    }).catch((error) => {
      const message = error instanceof Error ? error.message : "OpenAI could not analyse these videos.";
      return buildReviewOnlyAnalysis(message, "The videos were uploaded and frames were extracted, but AI analysis needs review.", transcript);
    });

    if (videoFailures.length > 0) {
      analysis.review_items = [
        ...(Array.isArray(analysis.review_items) ? analysis.review_items : []),
        ...videoFailures.map((failure) => ({
          field: "video_upload",
          reason: "One of the uploaded videos could not be processed.",
          evidence: failure,
          confidence: 0
        }))
      ];
      analysis.manual_review_needed = Array.from(new Set([...(Array.isArray(analysis.manual_review_needed) ? analysis.manual_review_needed : []), "video_upload"]));
    }

    const structured = structureSurvey(analysis, transcript);
    const isReviewOnly = analysis.is_roof_survey === false || Number(analysis.overall_confidence ?? 0) < 20;
    const durationSeconds = videos.reduce((total, video) => total + (Number.isFinite(video.durationSec) ? Number(video.durationSec) : 0), 0);

    const updatedSurvey = {
      ...structured,
      video_path: videos.map((video) => video.storagePath).join(","),
      video_duration_sec: durationSeconds > 0 ? Math.round(durationSeconds) : allFrames[allFrames.length - 1]?.timestamp ?? null,
      frames_extracted: allFrames.length,
      frame_paths: framePaths,
      updated_at: new Date().toISOString()
    };

    const { error: surveyUpdateError } = await supabase.from("surveys").update(updatedSurvey).eq("id", survey.id);
    if (surveyUpdateError) throw new Error(`Survey results could not be saved: ${surveyUpdateError.message}`);

    if (queueJobId) {
      const { error: completedJobError } = await supabase.from("survey_video_processing_jobs").update({ state: "completed", completed_at: new Date().toISOString(), updated_at: new Date().toISOString(), error_message: null }).eq("id", queueJobId);
      if (completedJobError) throw new Error(`Processing completion could not be recorded: ${completedJobError.message}`);
    }

    await supabase
      .from("jobs")
      .update({
        status: isReviewOnly ? "Survey Complete" : "Ready For AI Quote",
        updated_at: new Date().toISOString()
      })
      .eq("id", jobId);

    return NextResponse.json({
      ok: true,
      surveyId: survey.id,
      survey: {
        ...survey,
        ...updatedSurvey
      },
      analysis,
      transcript,
      videosProcessed: videos.length - videoFailures.length,
      totalFrames: allFrames.length
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Video survey processing failed.";
    await supabase
      .from("surveys")
      .update({
        processing_status: "failed",
        processing_error: message,
        updated_at: new Date().toISOString()
      })
      .eq("id", survey.id);

    if (queueJobId) await supabase.from("survey_video_processing_jobs").update({ state: "recoverable", error_message: message, updated_at: new Date().toISOString() }).eq("id", queueJobId);

    return NextResponse.json({ ok: false, error: message, surveyId: survey.id }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, error: "Processing job id is required." }, { status: 400 });
  const supabase = createSupabaseAdminClient();
  const { data: task, error } = await supabase.from("survey_video_processing_jobs")
    .select("id,job_id,survey_id,state,attempt_count,error_message,updated_at,completed_at")
    .eq("id", id).maybeSingle();
  if (error || !task) return NextResponse.json({ ok: false, error: error?.message || "Processing job not found." }, { status: 404 });
  const survey = task.survey_id ? await supabase.from("surveys").select("*").eq("id", task.survey_id).maybeSingle() : null;
  return NextResponse.json({ ok: true, job: task, survey: survey?.data ?? null });
}

async function readVideoPayload(request: Request): Promise<{ ok: true; jobId: string; videos: StoredVideoInput[] } | { ok: false; error: string }> {
  const contentType = request.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { jobId?: unknown; videos?: unknown } | null;
    const jobId = String(body?.jobId || "");
    const videos = Array.isArray(body?.videos) ? body.videos : [];

    if (!jobId || videos.length === 0) {
      return { ok: false, error: "Missing job id or uploaded videos." };
    }

    const cleanVideos = videos.slice(0, 4).map((video, index) => {
        const item = video as Record<string, unknown>;
        return {
          storagePath: String(item.storagePath || ""),
          label: String(item.label || `Video ${index + 1}`),
          fileName: item.fileName ? String(item.fileName) : undefined,
          fileSizeBytes: Number.isFinite(Number(item.fileSizeBytes)) ? Number(item.fileSizeBytes) : undefined,
          durationSec: Number.isFinite(Number(item.durationSec)) ? Number(item.durationSec) : undefined
        };
      }).filter((video) => video.storagePath);

    if (cleanVideos.length === 0) {
      return { ok: false, error: "No uploaded video storage paths were provided." };
    }

    return {
      ok: true,
      jobId,
      videos: cleanVideos
    };
  }
  return { ok: false, error: "Video files must be uploaded directly to private Storage using the resumable upload flow." };
}

async function insertSurveyVideoLog(supabase: AdminSupabaseClient, row: Record<string, unknown>) {
  const query = row.processing_job_id
    ? await supabase.from("survey_videos").upsert(row, { onConflict: "processing_job_id,storage_path" })
    : await supabase.from("survey_videos").insert(row);
  const { error } = query;
  if (error) {
    console.warn(`survey_videos log skipped: ${error.message}`);
  }
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "video";
}
