"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { SurveyAdaptiveSections, SurveyRecord } from "@/lib/types";
import * as tus from "tus-js-client";
import { appendRecordingChunk, deleteSavedRecording, finalizeRecording, getSavedRecordings, saveRecording } from "@/lib/survey/recordingStore";

type Props = {
  jobId: string;
  customerName: string;
  jobTitle: string;
  propertyAddress: string;
  initialMode?: "record" | "import";
};

type ProcessingResult = {
  surveyId: string;
  survey: Partial<SurveyRecord>;
  analysis: Record<string, any>;
  transcript: string;
  videosProcessed?: number;
  totalFrames?: number;
};

type VideoSlotStatus = "empty" | "uploading" | "ready" | "failed";

type VideoSlot = {
  id: string;
  label: string;
  status: VideoSlotStatus;
  progress: number;
  bytesSent?: number;
  bytesTotal?: number;
  mediaId?: string;
  file?: File;
  storagePath?: string;
  error?: string;
  durationSec?: number;
};

type ReviewItem = {
  field?: string;
  reason?: string;
  evidence?: string;
  confidence?: number;
};

type ReviewState = {
  surveyor_name: string;
  survey_type: string;
  roof_type: string;
  roof_condition: string;
  problem_observed: string;
  suspected_cause: string;
  recommended_works: string;
  measurements: string;
  access_notes: string;
  scaffold_required: boolean | null;
  scaffold_notes: string;
  safety_notes: string;
  weather_notes: string;
  customer_concerns: string;
  voice_note_transcript: string;
  raw_notes: string;
  no_photo_confirmation: boolean | null;
  adaptive_sections: SurveyAdaptiveSections;
  enabled_modules?: SurveyRecord["enabled_modules"];
};

const MAX_VIDEO_SLOTS = 4;

function createInitialVideoSlots(): VideoSlot[] {
  return [
    { id: "video-slot-1", label: "Video 1", status: "empty", progress: 0 },
    { id: "video-slot-2", label: "Video 2", status: "empty", progress: 0 }
  ];
}

export function VideoSurveyWorkspace({ jobId, customerName, jobTitle, propertyAddress, initialMode = "record" }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<"record" | "import">(initialMode);
  const [slots, setSlots] = useState<VideoSlot[]>(createInitialVideoSlots);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [cameraRequested, setCameraRequested] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingBytes, setRecordingBytes] = useState(0);
  const [savedRecordings, setSavedRecordings] = useState(0);
  const [maxUploadMb, setMaxUploadMb] = useState(2048);
  const [processing, setProcessing] = useState(false);
  const [savingReview, setSavingReview] = useState(false);
  const savingReviewRef = useRef(false);
  const [processingStatus, setProcessingStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [reviewState, setReviewState] = useState<ReviewState | null>(null);
  const [isPending, startTransition] = useTransition();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingStartedAtRef = useRef<number | null>(null);
  const segmentWritesRef = useRef<Promise<unknown>>(Promise.resolve());
  const recordingStorageErrorRef = useRef(false);

  const readySlots = useMemo(() => slots.filter((slot) => slot.status === "ready" && slot.storagePath), [slots]);

  useEffect(() => {
    const limit = Number(process.env.NEXT_PUBLIC_SURVEY_VIDEO_MAX_MB);
    if (Number.isFinite(limit) && limit > 0) setMaxUploadMb(limit);
    void getSavedRecordings(jobId).then((saved) => setSavedRecordings(saved.length)).catch(() => setError("Local recovery storage is unavailable in this browser."));
  }, [jobId]);

  useEffect(() => {
    const processingJobId = localStorage.getItem(`survey-video-processing:${jobId}`);
    if (!processingJobId) return;
    let active = true;
    setProcessing(true);
    setProcessingStatus("Restoring background processing status");
    void waitForProcessing(processingJobId).then(({ job, survey }) => {
      if (!active) return;
      if (job.state === "completed" && survey) {
        applySurveyResult(survey as Partial<SurveyRecord>);
        localStorage.removeItem(`survey-video-processing:${jobId}`);
      } else if (job.state === "failed") {
        setError(String(job.error_message || "Video processing failed. Retry from the job workspace."));
        localStorage.removeItem(`survey-video-processing:${jobId}`);
      }
    }).catch((resumeError) => { if (active) setError(resumeError instanceof Error ? resumeError.message : "Could not restore processing status."); })
      .finally(() => { if (active) { setProcessing(false); setProcessingStatus(null); } });
    return () => { active = false; };
  }, [jobId]);

  async function recoverSavedRecordings() {
    try {
      const saved = await getSavedRecordings(jobId);
      setSlots((current) => {
        const next = [...current];
        for (const item of saved) {
          if (next.some((slot) => slot.mediaId === item.id)) continue;
          const index = next.findIndex((slot) => slot.status === "empty");
          if (index < 0 && next.length >= MAX_VIDEO_SLOTS) break;
          const file = new File([item.blob], item.name, { type: item.type || item.blob.type || "video/webm" });
          const recovered: VideoSlot = { id: index >= 0 ? next[index].id : item.id, label: item.label, file, mediaId: item.id, status: "failed", progress: 0, error: "Recovered from this device. The recording may be incomplete; check it before retrying upload." };
          if (index >= 0) next[index] = recovered;
          else next.push(recovered);
        }
        return next;
      });
      setError(null);
    } catch (recoveryError) {
      setError(recoveryError instanceof Error ? recoveryError.message : "Could not recover saved recordings.");
    }
  }

  useEffect(() => {
    if (mode !== "record" || !cameraRequested) {
      stopCamera();
      return;
    }

    let active = true;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera capture is unavailable. Import an existing video instead.");
      return;
    }
    void navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: true
      })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        mediaStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch((cameraError) => {
        setError(cameraPermissionMessage(cameraError));
        setCameraRequested(false);
      });

    return () => {
      active = false;
      stopCamera();
    };
  }, [mode, cameraRequested]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordingSeconds((current) => current + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const confidenceItems = useMemo(() => {
    if (!result) return [];
    const analysis = result.analysis || {};
    const fieldConfidence = (analysis.field_confidence || {}) as Record<string, number>;
    return [
      { label: "Roof type", value: Number(fieldConfidence.roof_type || analysis.overall_confidence || 0) },
      { label: "Condition", value: Number(fieldConfidence.roof_condition || analysis.condition_confidence || analysis.overall_confidence || 0) },
      { label: "Problems", value: Number(fieldConfidence.problem_observed || analysis.overall_confidence || 0) },
      { label: "Recommendations", value: Number(fieldConfidence.recommended_works || analysis.overall_confidence || 0) }
    ];
  }, [result]);

  const reviewItems = useMemo<ReviewItem[]>(() => {
    const items = result?.analysis?.review_items;
    return Array.isArray(items) ? items : [];
  }, [result]);

  const fieldConfidence = useMemo<Record<string, number>>(() => {
    const confidence = result?.analysis?.field_confidence;
    return typeof confidence === "object" && confidence ? confidence : {};
  }, [result]);

  function reviewFor(field: string) {
    return reviewItems.find((item) => normaliseField(item.field) === normaliseField(field));
  }

  function stopCamera() {
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }

  function updateSlot(slotId: string, updates: Partial<VideoSlot>) {
    setSlots((current) => current.map((slot) => (slot.id === slotId ? { ...slot, ...updates } : slot)));
  }

  function addVideoSlot() {
    setSlots((current) => {
      if (current.length >= MAX_VIDEO_SLOTS) return current;
      return [
        ...current,
        {
          id: `video-slot-${Date.now()}`,
          label: `Video ${current.length + 1}`,
          status: "empty",
          progress: 0
        }
      ];
    });
  }

  async function onSelectFile(file: File | null, slotId?: string, durationSec?: number, mediaIdOverride?: string) {
    setError(null);
    setResult(null);
    setReviewState(null);

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(file ? URL.createObjectURL(file) : null);

    if (!file) return;

    const targetSlotId = slotId || slots.find((slot) => slot.status === "empty" || slot.status === "failed")?.id || slots[0]?.id;
    if (!targetSlotId) {
      setError("No video slot is available.");
      return;
    }

    if (file.size > maxUploadMb * 1024 * 1024) {
      setError(`This video is ${(file.size / 1024 / 1024).toFixed(0)} MB. The configured upload limit is ${maxUploadMb} MB.`);
      return;
    }

    const existingSlot = slots.find((slot) => slot.id === targetSlotId);
    const stableId = mediaIdOverride || (existingSlot?.file === file && existingSlot.mediaId ? existingSlot.mediaId : crypto.randomUUID());
    try {
      await saveRecording({ id: stableId, jobId, label: slots.find((slot) => slot.id === targetSlotId)?.label || "Survey video", name: file.name, type: file.type, updatedAt: Date.now(), blob: file });
    } catch (storageError) {
      setError(storageError instanceof Error ? `${storageError.message} Free device storage and retry.` : "Insufficient device storage to protect this video before upload.");
      return;
    }

    updateSlot(targetSlotId, {
      file,
      mediaId: stableId,
      status: "uploading",
      progress: 0,
      bytesSent: 0,
      bytesTotal: file.size,
      error: undefined,
      storagePath: undefined,
      durationSec
    });

    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error("Your sign-in expired. Sign in again, then retry this upload.");
      const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!projectUrl) throw new Error("Supabase Storage is not configured.");
      const endpoint = new URL(projectUrl);
      endpoint.hostname = endpoint.hostname.replace(".supabase.co", ".storage.supabase.co");
      endpoint.pathname = "/storage/v1/upload/resumable";
      const safeName = safeFileName(file.name || "survey-video.webm");
      const mediaId = stableId;
      const storagePath = `surveys/${jobId}/${mediaId}-${safeName}`;
      const prepareResponse = await fetch("/api/survey/video-upload/prepare", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, mediaId, storagePath, fileName: file.name, fileSizeBytes: file.size, durationSec })
      });
      const preparePayload = await prepareResponse.json().catch(() => null) as { error?: string } | null;
      if (!prepareResponse.ok) throw new Error(preparePayload?.error || "Private video storage is unavailable.");
      let resolveUpload!: () => void;
      let rejectUpload!: (reason: Error) => void;
      const startTusUpload = async (previousUpload?: Awaited<ReturnType<tus.Upload["findPreviousUploads"]>>[number]): Promise<void> => {
        const uploadComplete = new Promise<void>((resolve, reject) => { resolveUpload = resolve; rejectUpload = reject; });
        const resumableUpload = new tus.Upload(file, {
          endpoint: endpoint.toString(), chunkSize: 6 * 1024 * 1024,
          retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
            "x-upsert": "false"
          },
          metadata: { bucketName: "survey-videos", objectName: storagePath, contentType: file.type || "video/webm", cacheControl: "3600" },
          fingerprint: async (uploadFile) => `war-survey:${jobId}:${mediaId}:${uploadFile.size}:${uploadFile.name}`,
          onProgress: (bytesSent, bytesTotal) => updateSlot(targetSlotId, { progress: Math.round((bytesSent / bytesTotal) * 100), bytesSent, bytesTotal }),
          onError: rejectUpload,
          onSuccess: resolveUpload
        });
        if (previousUpload) resumableUpload.resumeFromPreviousUpload(previousUpload);
        resumableUpload.start();
        await uploadComplete;
      };
      const resumableUpload = new tus.Upload(file, {
        endpoint: endpoint.toString(), chunkSize: 6 * 1024 * 1024,
        retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
        fingerprint: async (uploadFile) => `war-survey:${jobId}:${mediaId}:${uploadFile.size}:${uploadFile.name}`
      });
      const previous = await resumableUpload.findPreviousUploads();
      try {
        await startTusUpload(previous[0]);
      } catch (resumeError) {
        const expiredStatus = resumeError instanceof tus.DetailedError ? resumeError.originalResponse?.getStatus() : null;
        if (!previous[0] || ![404, 410].includes(Number(expiredStatus))) throw resumeError;
        const { data: existing, error: lookupError } = await supabase.storage.from("survey-videos").list(`surveys/${jobId}`, { search: `${mediaId}-${safeName}`, limit: 10 });
        if (lookupError) throw lookupError;
        if (!existing?.some((object) => object.name === `${mediaId}-${safeName}`)) {
          await tus.defaultOptions.urlStorage.removeUpload(previous[0].urlStorageKey);
          await startTusUpload();
        }
      }

      const { data: verifiedObject, error: verifyError } = await supabase.storage.from("survey-videos").list(`surveys/${jobId}`, { search: `${mediaId}-${safeName}`, limit: 10 });
      if (verifyError || !verifiedObject?.some((object) => object.name === `${mediaId}-${safeName}`)) throw new Error(verifyError?.message || "Storage did not confirm the uploaded video. Retry to resume.");
      const completeResponse = await fetch("/api/survey/video-upload/prepare", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mediaId, state: "uploaded" })
      });
      if (!completeResponse.ok) throw new Error("The video transferred, but its upload record could not be verified. Retry status verification.");
      await deleteSavedRecording(stableId).catch(() => undefined);
      setSavedRecordings((count) => Math.max(0, count - 1));

      updateSlot(targetSlotId, {
        status: "ready",
        progress: 100,
        bytesSent: file.size,
        bytesTotal: file.size,
        storagePath
      });
    } catch (uploadError) {
      await fetch("/api/survey/video-upload/prepare", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: stableId, state: "failed", error: uploadError instanceof Error ? uploadError.message : "Upload failed." })
      }).catch(() => undefined);
      updateSlot(targetSlotId, {
        status: "failed",
        progress: 0,
        error: uploadError instanceof Error ? uploadError.message : "Upload failed."
      });
    }
  }

  function startRecording() {
    const stream = mediaStreamRef.current;
    if (!stream) {
      setError("Camera stream is not ready yet.");
      return;
    }

    setError(null);
    setRecordingSeconds(0);
    setRecordingBytes(0);
    recordingStartedAtRef.current = Date.now();
    const recordingId = crypto.randomUUID();
    recordingStorageErrorRef.current = false;
    segmentWritesRef.current = Promise.resolve();
    let recordedBytes = 0;
    const supportedMime = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((mime) => MediaRecorder.isTypeSupported(mime));
    const recorder = new MediaRecorder(stream, supportedMime ? { mimeType: supportedMime } : undefined);

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        recordedBytes += event.data.size;
        setRecordingBytes(recordedBytes);
        if (recordedBytes >= maxUploadMb * 1024 * 1024 && recorder.state === "recording") {
          setError(`Reached the ${maxUploadMb} MB recording limit. Saving the captured video now.`);
          recorder.stop();
        }
        segmentWritesRef.current = segmentWritesRef.current.then(() => appendRecordingChunk(recordingId, jobId, event.data))
          .then(() => setSavedRecordings(1))
          .catch(() => {
            recordingStorageErrorRef.current = true;
            setError("Device storage could not save the complete recording. Recording stopped; any saved segments remain on this device for recovery.");
            if (recorder.state === "recording") recorder.stop();
          });
      }
    };

    recorder.onstop = () => {
      setFinalizing(true);
      void segmentWritesRef.current.then(() => getSavedRecordings(jobId)).then(async (saved) => {
      if (recordingStorageErrorRef.current) {
        setSavedRecordings(saved.length);
        return;
      }
      const blob = saved.find((item) => item.id === recordingId)?.blob;
      if (!blob || blob.size === 0) throw new Error("No recoverable recording segments were saved.");
      const file = new File([blob], `survey-${Date.now()}.${blob.type.startsWith("video/mp4") ? "mp4" : "webm"}`, { type: blob.type || "video/webm" });
      const durationSec = recordingStartedAtRef.current ? Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000)) : undefined;
      recordingStartedAtRef.current = null;
      await finalizeRecording(recordingId, file, jobId, "Survey recording");
      setSavedRecordings(1);
      await onSelectFile(file, undefined, durationSec, recordingId);
      }).catch((saveError) => setError(saveError instanceof Error ? saveError.message : "Could not save the recording on this device.")).finally(() => setFinalizing(false));
      setRecording(false);
    };

    mediaRecorderRef.current = recorder;
    recorder.start(5000);
    setRecording(true);
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
  }

  async function processVideos() {
    if (readySlots.length === 0) {
      setError("Upload at least one video first.");
      return;
    }

    setProcessing(true);
    setError(null);

    try {
    const response = await fetch("/api/survey/process-video", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobId,
        videos: readySlots.map((slot) => ({
          storagePath: slot.storagePath,
          label: slot.label,
          fileName: slot.file?.name,
          fileSizeBytes: slot.file?.size,
          durationSec: slot.durationSec
        }))
      })
    });

    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; error?: string; queued?: boolean; processingJobId?: string; surveyId?: string; state?: string }
      | null;
    if (!response.ok || !payload?.ok || !payload.processingJobId) {
      throw new Error(payload?.error || "Video survey processing failed.");
    }
    try { localStorage.setItem(`survey-video-processing:${jobId}`, payload.processingJobId); } catch { /* Processing can still be followed while this page remains open. */ }
    setProcessingStatus("Queued for background processing");
      const completed = await waitForProcessing(payload.processingJobId);
      if (completed.job.state !== "completed" || !completed.survey) throw new Error(completed.job.error_message || "Processing did not complete. Retry from the job screen.");
      try { localStorage.removeItem(`survey-video-processing:${jobId}`); } catch { /* The processing result is already available. */ }
      applySurveyResult(completed.survey);
    } catch (pollError) {
      setError(pollError instanceof Error ? pollError.message : "Could not retrieve processing status.");
    } finally {
      setProcessing(false);
      setProcessingStatus(null);
    }
  }

  async function waitForProcessing(processingJobId: string): Promise<{ job: Record<string, any>; survey: Partial<SurveyRecord> | null }> {
    while (true) {
      const response = await fetch(`/api/survey/process-video?id=${encodeURIComponent(processingJobId)}`, { cache: "no-store" });
      const payload = await response.json().catch(() => null) as { ok?: boolean; error?: string; job?: Record<string, any>; survey?: Partial<SurveyRecord> | null } | null;
      if (!response.ok || !payload?.ok || !payload.job) throw new Error(payload?.error || "Could not read background processing status.");
      setProcessingStatus(payload.job.state === "running" ? "Processing in background" : payload.job.state === "recoverable" ? "Processing will retry automatically" : "Queued for background processing");
      if (["completed", "failed"].includes(payload.job.state)) return { job: payload.job, survey: payload.survey || null };
      await new Promise((resolve) => window.setTimeout(resolve, 5000));
    }
  }

  function applySurveyResult(survey: Partial<SurveyRecord>) {
    setResult({ surveyId: survey.id || "", survey, analysis: (survey.ai_raw_response as Record<string, any>) || {}, transcript: survey.voice_note_transcript || "" });
    setReviewState({
      surveyor_name: survey.surveyor_name || "Andrew Bailey", survey_type: survey.survey_type || "Other / Misc", roof_type: survey.roof_type || "Other",
      roof_condition: survey.roof_condition || "", problem_observed: survey.problem_observed || "", suspected_cause: survey.suspected_cause || "",
      recommended_works: survey.recommended_works || "", measurements: survey.measurements || "", access_notes: survey.access_notes || "",
      scaffold_required: survey.scaffold_required ?? null, scaffold_notes: survey.scaffold_notes || "", safety_notes: survey.safety_notes || "",
      weather_notes: survey.weather_notes || "", customer_concerns: survey.customer_concerns || "", voice_note_transcript: survey.voice_note_transcript || "",
      raw_notes: survey.raw_notes || "", no_photo_confirmation: survey.no_photo_confirmation ?? null, adaptive_sections: survey.adaptive_sections || {}, enabled_modules: survey.enabled_modules
    });
  }

  async function saveReview() {
    if (!reviewState || savingReviewRef.current) return;
    savingReviewRef.current = true;
    setSavingReview(true);
    setError(null);

    try {
    const response = await fetch(`/api/jobs/${jobId}/survey`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...reviewState, ...(result?.survey.updated_at ? { expected_updated_at: result.survey.updated_at } : {}) })
    });

    const payload = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!response.ok || !payload?.ok) {
      setError(payload?.error || "Survey review could not be saved.");
      return;
    }

    startTransition(() => {
      router.push(`/jobs/${jobId}`);
      router.refresh();
    });
    } catch {
      setError("Could not save the survey review. Check your connection and try again.");
    } finally {
      savingReviewRef.current = false;
      setSavingReview(false);
    }
  }

  return (
    <div className="stack">
      <div className="card p-5">
        <div className="grid gap-4 md:grid-cols-4">
          <Summary label="Customer" value={customerName} />
          <Summary label="Job" value={jobTitle} />
          <Summary label="Address" value={propertyAddress} />
          <Summary label="Mode" value={mode === "record" ? "Record Now" : "Import Video"} />
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="card p-5">
          <div className="flex gap-2">
            <button className={mode === "record" ? "button-primary" : "button-ghost"} disabled={recording || finalizing} onClick={() => setMode("record")} type="button">
              Record Now
            </button>
            <button className={mode === "import" ? "button-primary" : "button-ghost"} disabled={recording || finalizing} onClick={() => setMode("import")} type="button">
              Import Video
            </button>
          </div>

          <div className="mt-5 overflow-hidden rounded-[8px] border border-[var(--border)] bg-black">
            {mode === "record" ? (
              <div className="relative aspect-video">
                <video autoPlay className="h-full w-full object-cover" muted playsInline ref={videoRef} />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-[rgba(0,0,0,0.55)] px-4 py-3 text-sm text-white">
                  <span>{recording ? `Recording | ${formatDuration(recordingSeconds)} | ${(recordingBytes / 1024 / 1024).toFixed(0)} MB` : cameraRequested ? "Rear camera preview" : "Camera is off"}</span>
                  <span>{recording ? "Recording" : cameraRequested ? "Camera requested" : "Not started"}</span>
                </div>
              </div>
            ) : previewUrl ? (
              <video className="aspect-video w-full bg-black object-contain" controls src={previewUrl} />
            ) : (
              <div className="flex aspect-video items-center justify-center text-sm text-[var(--muted)]">Choose a survey video to preview it here.</div>
            )}
          </div>

          {recording && recordingBytes >= maxUploadMb * 0.9 * 1024 * 1024 ? <p className="mt-3 text-sm text-[#fbbf24]">Approaching the configured {maxUploadMb} MB video limit. Stop recording soon to save the clip cleanly.</p> : null}

          <div className="mt-5 flex flex-wrap gap-3">
            {mode === "record" && !cameraRequested ? (
              <button className="button-primary" onClick={() => { setError(null); setCameraRequested(true); }} type="button">Start camera</button>
            ) : mode === "record" ? (
              recording ? (
                <button className="button-primary" onClick={stopRecording} type="button">
                  Stop Recording
                </button>
              ) : (
                <button className="button-primary" disabled={finalizing} onClick={startRecording} type="button">
                  {finalizing ? "Saving recording..." : "Start Recording"}
                </button>
              )
            ) : null}

            <label className="button-secondary cursor-pointer">
              {mode === "record" ? "Import Instead" : "Choose Video"}
              <input
                accept="video/*"
                className="hidden"
                disabled={recording || finalizing}
                onChange={(event) => void onSelectFile(event.target.files?.[0] ?? null)}
                type="file"
              />
            </label>
          </div>
          {mode === "record" && !cameraRequested ? <p className="mt-3 text-sm text-[var(--muted)]">Camera and microphone access are used to record the site survey. You can also import an existing video.</p> : null}

          <div className="mt-5 space-y-3">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="section-kicker text-[0.65rem] uppercase">Survey Videos</p>
                <p className="mt-1 text-xs text-[var(--muted)]">Upload up to four labelled clips. Front and rear videos work better than one long file.</p>
                <p className="mt-1 text-xs text-[var(--muted)]">Maximum video size: {maxUploadMb} MB. Recordings save to this device in 5 second segments when supported.</p>
              </div>
              <p className="text-xs text-[var(--muted)]">{readySlots.length} ready</p>
            </div>

            {slots.map((slot, index) => (
              <div
                className={`rounded-[10px] border p-3 ${
                  slot.status === "ready" ? "border-[var(--gold)] bg-[rgba(212,175,55,0.08)]" : "border-[var(--border)] bg-[var(--card)]"
                }`}
                key={slot.id}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    aria-label={`Video ${index + 1} label`}
                    className="min-h-11 flex-1 border-0 bg-transparent text-sm font-semibold text-white outline-none"
                    onChange={(event) => updateSlot(slot.id, { label: event.target.value })}
                    placeholder={`Video ${index + 1}`}
                    value={slot.label}
                  />

                  <span className={`text-xs font-semibold ${slot.status === "ready" ? "text-[var(--gold)]" : slot.status === "failed" ? "text-[#ff9a91]" : "text-[var(--muted)]"}`}>
                    {slot.status === "ready" ? "Ready" : slot.status === "uploading" ? "Uploading" : slot.status === "failed" ? "Failed" : "Empty"}
                  </span>

                  <label className="button-secondary min-h-11 cursor-pointer px-3 py-2 text-xs">
                    {slot.status === "ready" ? "Replace" : "Select"}
                    <input
                      accept="video/*"
                      className="hidden"
                      disabled={recording || finalizing}
                      onChange={(event) => void onSelectFile(event.target.files?.[0] ?? null, slot.id)}
                      type="file"
                    />
                  </label>
                </div>

                {slot.file ? (
                  <div className="mt-2 flex flex-wrap items-center gap-3"><p className="text-xs text-[var(--muted)]">
                    {slot.file.name} | {(slot.file.size / (1024 * 1024)).toFixed(1)} MB {slot.durationSec ? `| ${formatDuration(slot.durationSec)}` : ""}
                  </p><button className="text-sm text-[var(--gold-l)] underline" disabled={recording || finalizing} onClick={() => { setPreviewUrl(URL.createObjectURL(slot.file!)); setMode("import"); }} type="button">Preview video</button></div>
                ) : null}

                {slot.status === "uploading" ? (
                  <div className="mt-3">
                    <div className="h-1 overflow-hidden rounded-full bg-[var(--elevated)]">
                      <div className="h-full rounded-full bg-[var(--gold)] transition-all" style={{ width: `${slot.progress}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)]">{slot.bytesSent ? `${(slot.bytesSent / 1024 / 1024).toFixed(1)} / ${((slot.bytesTotal || 0) / 1024 / 1024).toFixed(1)} MB` : "Starting resumable upload"} · {slot.progress}%</p>
                  </div>
                ) : null}

                {slot.error ? <p className="mt-2 text-xs text-[#ff9a91]">{slot.error}</p> : null}
              </div>
            ))}

            <div className="flex flex-wrap gap-3">
              {savedRecordings > 0 ? <button className="button-secondary min-h-11" onClick={recoverSavedRecordings} type="button">Recover saved recording ({savedRecordings})</button> : null}
              {slots.filter((slot) => slot.status === "failed" && slot.file).map((slot) => <button className="button-secondary min-h-11" key={`retry-${slot.id}`} onClick={() => void onSelectFile(slot.file!, slot.id, slot.durationSec)} type="button">Retry {slot.label}</button>)}
              {slots.length < MAX_VIDEO_SLOTS ? (
                <button className="button-ghost min-h-11" onClick={addVideoSlot} type="button">
                  Add another video
                </button>
              ) : null}

              <button className="button-primary min-h-11" disabled={readySlots.length === 0 || processing || recording || finalizing} onClick={processVideos} type="button">
                {processing ? "Processing videos..." : readySlots.length > 0 ? `Process ${readySlots.length} video${readySlots.length === 1 ? "" : "s"}` : "Upload videos first"}
              </button>
            </div>
          </div>

          {error ? <p className="mt-4 text-sm text-[#ff9a91]">{error}</p> : null}
        </div>

        <div className="card p-5">
          <p className="section-kicker text-[0.65rem] uppercase">Processing</p>
          <p className="mt-4 text-sm text-[var(--text)]">{result ? "Processing complete. Review the survey below." : processing ? "Processing your uploaded videos." : "Upload at least one video to begin processing."}</p>
          {processingStatus ? <p aria-live="polite" className="mt-4 text-sm text-[var(--gold-l)]">{processingStatus}. You can leave this page; processing continues in the background.</p> : null}
        </div>
      </div>

      {result && reviewState ? (
        <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
          <div className="stack">
            <div className="card p-5">
              <p className="section-kicker text-[0.65rem] uppercase">Confidence</p>
              <div className="mt-4 space-y-3">
                {confidenceItems.map((item) => (
                  <ConfidenceRow key={item.label} label={item.label} value={item.value} />
                ))}
              </div>
            </div>
            <div className="card p-5">
              <p className="section-kicker text-[0.65rem] uppercase">Transcript</p>
              <p className="mt-3 whitespace-pre-line text-sm text-[var(--text)]">{result.transcript || "No transcript returned."}</p>
            </div>
            <div className="card p-5">
              <p className="section-kicker text-[0.65rem] uppercase">Needs Review</p>
              <div className="mt-4 space-y-3">
                {reviewItems.length > 0 ? (
                  reviewItems.map((item, index) => (
                    <div className="rounded-[8px] border border-[#f59e0b66] bg-[rgba(245,158,11,0.08)] p-3 text-sm" key={`${item.field || "field"}-${index}`}>
                      <p className="font-semibold text-[#fbbf24]">{humaniseField(item.field || "Survey field")}</p>
                      <p className="mt-1 text-[var(--text)]">{item.reason || "Needs Andy to confirm before quoting."}</p>
                      {item.evidence ? <p className="mt-2 text-xs text-[var(--muted)]">Evidence: {item.evidence}</p> : null}
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-[var(--muted)]">No specific review flags returned.</p>
                )}
              </div>
            </div>
          </div>

          <div className="card p-5">
            <p className="section-kicker text-[0.65rem] uppercase">Review Survey</p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Field label="Surveyor" onChange={(value) => setReviewState((current) => (current ? { ...current, surveyor_name: value } : current))} value={reviewState.surveyor_name} />
              <Field confidence={fieldConfidence.survey_type} label="Survey Type" onChange={(value) => setReviewState((current) => (current ? { ...current, survey_type: value } : current))} review={reviewFor("survey_type")} value={reviewState.survey_type} />
              <Field confidence={fieldConfidence.roof_type} label="Roof Type" onChange={(value) => setReviewState((current) => (current ? { ...current, roof_type: value } : current))} review={reviewFor("roof_type")} value={reviewState.roof_type} />
              <Field confidence={fieldConfidence.roof_condition} label="Condition" onChange={(value) => setReviewState((current) => (current ? { ...current, roof_condition: value } : current))} review={reviewFor("roof_condition")} value={reviewState.roof_condition} />
              <Field confidence={fieldConfidence.problem_observed} label="Problem Observed" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, problem_observed: value } : current))} review={reviewFor("problem_observed")} value={reviewState.problem_observed} />
              <Field confidence={fieldConfidence.suspected_cause} label="Suspected Cause" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, suspected_cause: value } : current))} review={reviewFor("suspected_cause")} value={reviewState.suspected_cause} />
              <Field confidence={fieldConfidence.recommended_works} label="Recommended Works" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, recommended_works: value } : current))} review={reviewFor("recommended_works")} value={reviewState.recommended_works} />
              <Field confidence={fieldConfidence.access_notes} label="Access Notes" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, access_notes: value } : current))} review={reviewFor("access_notes")} value={reviewState.access_notes} />
              <label className="block"><span className="label">Scaffold required</span><select className="field" value={reviewState.scaffold_required === null ? "unknown" : String(reviewState.scaffold_required)} onChange={(event) => setReviewState((current) => current ? { ...current, scaffold_required: event.target.value === "unknown" ? null : event.target.value === "true" } : current)}><option value="unknown">Not assessed</option><option value="true">Yes</option><option value="false">No</option></select></label>
              <Field confidence={fieldConfidence.scaffold_required} label="Scaffold Notes" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, scaffold_notes: value } : current))} review={reviewFor("scaffold_required")} value={reviewState.scaffold_notes} />
              <Field confidence={fieldConfidence.safety_notes} label="Safety Notes" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, safety_notes: value } : current))} review={reviewFor("safety_notes")} value={reviewState.safety_notes} />
              <Field confidence={fieldConfidence.measurements} label="Measurements" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, measurements: value } : current))} review={reviewFor("measurements")} value={reviewState.measurements} />
              <Field label="Raw Notes" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, raw_notes: value } : current))} value={reviewState.raw_notes} />
            </div>
            <div className="mt-5 flex flex-wrap gap-3">
              <button className="button-primary" disabled={isPending || savingReview} onClick={saveReview} type="button">
                {isPending || savingReview ? "Saving..." : "Save Survey Review"}
              </button>
              <button className="button-ghost" onClick={() => router.push(`/jobs/${jobId}/survey`)} type="button">
                Open Manual Survey
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[8px] border border-[var(--border)] p-4">
      <p className="label">{label}</p>
      <p className="mt-2 text-sm text-white">{value}</p>
    </div>
  );
}

function ConfidenceRow({ label, value }: { label: string; value: number }) {
  const tone = value >= 85 ? "#10b981" : value >= 60 ? "#f59e0b" : "#ef4444";
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--text)]">{label}</span>
        <span style={{ color: tone }}>{Math.max(0, Math.min(100, Math.round(value)))}%</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--card)]">
        <div style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: tone }} className="h-full rounded-full" />
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  multiline,
  confidence,
  review
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  confidence?: number;
  review?: ReviewItem;
}) {
  const needsReview = Boolean(review) || (typeof confidence === "number" && confidence > 0 && confidence < 60);
  const fieldClassName = `field ${needsReview ? "!border-[#f59e0b] !bg-[rgba(245,158,11,0.07)]" : ""}`;

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <label className="label">{label}</label>
        {typeof confidence === "number" ? <span className="text-xs text-[var(--muted)]">{Math.round(confidence)}%</span> : null}
      </div>
      {multiline ? (
        <textarea className={`${fieldClassName} min-h-28`} onChange={(event) => onChange(event.target.value)} value={value} />
      ) : (
        <input className={fieldClassName} onChange={(event) => onChange(event.target.value)} value={value} />
      )}
      {review ? <p className="mt-2 text-xs text-[#fbbf24]">{review.reason || "Needs review before quoting."}</p> : null}
    </div>
  );
}

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function cameraPermissionMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") return "Camera or microphone permission was denied. Allow access in browser settings, then reload, or import a video instead.";
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "No camera or microphone was found. Import a video instead.";
  if (name === "NotReadableError" || name === "TrackStartError") return "The camera is busy in another app. Close that app and try again, or import a video.";
  return error instanceof Error ? error.message : "Camera access failed. Import a video instead.";
}

function normaliseField(value: unknown) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function humaniseField(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function safeFileName(value: string) {
  const clean = value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return clean || "survey-video.webm";
}
