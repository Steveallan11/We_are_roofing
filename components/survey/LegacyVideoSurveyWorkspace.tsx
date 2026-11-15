"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { SurveyAdaptiveSections, SurveyRecord } from "@/lib/types";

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
  scaffold_required: boolean;
  scaffold_notes: string;
  safety_notes: string;
  weather_notes: string;
  customer_concerns: string;
  voice_note_transcript: string;
  raw_notes: string;
  no_photo_confirmation: boolean;
  adaptive_sections: SurveyAdaptiveSections;
};

const MAX_VIDEO_SLOTS = 4;
const STEP_LABELS = ["Videos uploaded", "Frames extracted", "Audio transcribed", "AI analysis complete", "Survey ready"];

function createInitialVideoSlots(): VideoSlot[] {
  return [
    { id: "video-slot-1", label: "Video 1", status: "empty", progress: 0 },
    { id: "video-slot-2", label: "Video 2", status: "empty", progress: 0 }
  ];
}

export function LegacyVideoSurveyWorkspace({ jobId, customerName, jobTitle, propertyAddress, initialMode = "record" }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<"record" | "import">(initialMode);
  const [slots, setSlots] = useState<VideoSlot[]>(createInitialVideoSlots);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [reviewState, setReviewState] = useState<ReviewState | null>(null);
  const [isPending, startTransition] = useTransition();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordingStartedAtRef = useRef<number | null>(null);

  const readySlots = useMemo(() => slots.filter((slot) => slot.status === "ready" && slot.storagePath), [slots]);

  useEffect(() => {
    if (mode !== "record") {
      stopCamera();
      return;
    }

    let active = true;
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
        setError(cameraError instanceof Error ? cameraError.message : "Camera access failed.");
      });

    return () => {
      active = false;
      stopCamera();
    };
  }, [mode]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordingSeconds((current) => current + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    if (!processing) return;
    setProcessingStep(0);
    const timer = window.setInterval(() => {
      setProcessingStep((current) => Math.min(current + 1, STEP_LABELS.length - 1));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [processing]);

  useEffect(() => {
    return () => {
      stopCamera();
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

  async function onSelectFile(file: File | null, slotId?: string, durationSec?: number) {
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

    updateSlot(targetSlotId, {
      file,
      status: "uploading",
      progress: 15,
      error: undefined,
      storagePath: undefined,
      durationSec
    });

    try {
      const supabase = getSupabaseBrowserClient();
      const safeName = safeFileName(file.name || "survey-video.webm");
      const storagePath = `surveys/${jobId}/${Date.now()}-${targetSlotId}-${safeName}`;
      const upload = await supabase.storage.from("survey-videos").upload(storagePath, file, {
        contentType: file.type || "video/webm",
        upsert: false
      });

      if (upload.error) {
        throw new Error(upload.error.message);
      }

      updateSlot(targetSlotId, {
        status: "ready",
        progress: 100,
        storagePath: upload.data.path
      });
    } catch (uploadError) {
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
    recordingStartedAtRef.current = Date.now();
    chunksRef.current = [];
    const recorder = new MediaRecorder(stream, {
      mimeType: MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus"
        : "video/webm"
    });

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };

    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" });
      const file = new File([blob], `survey-${Date.now()}.webm`, { type: blob.type || "video/webm" });
      const durationSec = recordingStartedAtRef.current ? Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000)) : undefined;
      recordingStartedAtRef.current = null;
      void onSelectFile(file, undefined, durationSec);
      setRecording(false);
    };

    mediaRecorderRef.current = recorder;
    recorder.start();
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
      | { ok?: boolean; error?: string; surveyId?: string; survey?: Partial<SurveyRecord>; analysis?: Record<string, any>; transcript?: string; videosProcessed?: number; totalFrames?: number }
      | null;

    setProcessing(false);
    setProcessingStep(STEP_LABELS.length - 1);

    if (!response.ok || !payload?.ok || !payload.surveyId || !payload.survey) {
      setError(payload?.error || "Video survey processing failed.");
      return;
    }

    const nextResult: ProcessingResult = {
      surveyId: payload.surveyId,
      survey: payload.survey,
      analysis: payload.analysis || {},
      transcript: payload.transcript || "",
      videosProcessed: payload.videosProcessed,
      totalFrames: payload.totalFrames
    };

    setResult(nextResult);
    setReviewState({
      surveyor_name: payload.survey.surveyor_name || "Andrew Bailey",
      survey_type: payload.survey.survey_type || "Other / Misc",
      roof_type: payload.survey.roof_type || "Other",
      roof_condition: payload.survey.roof_condition || "",
      problem_observed: payload.survey.problem_observed || "",
      suspected_cause: payload.survey.suspected_cause || "",
      recommended_works: payload.survey.recommended_works || "",
      measurements: payload.survey.measurements || "",
      access_notes: payload.survey.access_notes || "",
      scaffold_required: Boolean(payload.survey.scaffold_required),
      scaffold_notes: payload.survey.scaffold_notes || "",
      safety_notes: payload.survey.safety_notes || "",
      weather_notes: payload.survey.weather_notes || "",
      customer_concerns: payload.survey.customer_concerns || "",
      voice_note_transcript: payload.survey.voice_note_transcript || payload.transcript || "",
      raw_notes: payload.survey.raw_notes || "",
      no_photo_confirmation: Boolean(payload.survey.no_photo_confirmation),
      adaptive_sections: payload.survey.adaptive_sections || {}
    });
  }

  async function saveReview() {
    if (!reviewState) return;
    setError(null);

    const response = await fetch(`/api/jobs/${jobId}/survey`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reviewState)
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
            <button className={mode === "record" ? "button-primary" : "button-ghost"} onClick={() => setMode("record")} type="button">
              Record Now
            </button>
            <button className={mode === "import" ? "button-primary" : "button-ghost"} onClick={() => setMode("import")} type="button">
              Import Video
            </button>
          </div>

          <div className="mt-5 overflow-hidden rounded-[8px] border border-[var(--border)] bg-black">
            {mode === "record" ? (
              <div className="relative aspect-video">
                <video autoPlay className="h-full w-full object-cover" muted playsInline ref={videoRef} />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-[rgba(0,0,0,0.55)] px-4 py-3 text-sm text-white">
                  <span>{recording ? `Listening on site notes | ${formatDuration(recordingSeconds)}` : "Rear camera preview"}</span>
                  <span>{recording ? "Recording" : "Ready"}</span>
                </div>
              </div>
            ) : previewUrl ? (
              <video className="aspect-video w-full bg-black object-contain" controls src={previewUrl} />
            ) : (
              <div className="flex aspect-video items-center justify-center text-sm text-[var(--muted)]">Choose a survey video to preview it here.</div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            {mode === "record" ? (
              recording ? (
                <button className="button-primary" onClick={stopRecording} type="button">
                  Stop Recording
                </button>
              ) : (
                <button className="button-primary" onClick={startRecording} type="button">
                  Start Recording
                </button>
              )
            ) : null}

            <label className="button-secondary cursor-pointer">
              {mode === "record" ? "Import Instead" : "Choose Video"}
              <input
                accept="video/*"
                className="hidden"
                onChange={(event) => void onSelectFile(event.target.files?.[0] ?? null)}
                type="file"
              />
            </label>
          </div>

          <div className="mt-5 space-y-3">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="section-kicker text-[0.65rem] uppercase">Survey Videos</p>
                <p className="mt-1 text-xs text-[var(--muted)]">Upload up to four labelled clips. Front and rear videos work better than one long file.</p>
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
                      onChange={(event) => void onSelectFile(event.target.files?.[0] ?? null, slot.id)}
                      type="file"
                    />
                  </label>
                </div>

                {slot.file ? (
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    {slot.file.name} | {(slot.file.size / (1024 * 1024)).toFixed(1)} MB {slot.durationSec ? `| ${formatDuration(slot.durationSec)}` : ""}
                  </p>
                ) : null}

                {slot.status === "uploading" ? (
                  <div className="mt-3">
                    <div className="h-1 overflow-hidden rounded-full bg-[var(--elevated)]">
                      <div className="h-full rounded-full bg-[var(--gold)] transition-all" style={{ width: `${slot.progress}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)]">Uploading direct to Supabase Storage...</p>
                  </div>
                ) : null}

                {slot.error ? <p className="mt-2 text-xs text-[#ff9a91]">{slot.error}</p> : null}
              </div>
            ))}

            <div className="flex flex-wrap gap-3">
              {slots.length < MAX_VIDEO_SLOTS ? (
                <button className="button-ghost min-h-11" onClick={addVideoSlot} type="button">
                  Add another video
                </button>
              ) : null}

              <button className="button-primary min-h-11" disabled={readySlots.length === 0 || processing} onClick={processVideos} type="button">
                {processing ? "Processing videos..." : readySlots.length > 0 ? `Process ${readySlots.length} video${readySlots.length === 1 ? "" : "s"}` : "Upload videos first"}
              </button>
            </div>
          </div>

          {error ? <p className="mt-4 text-sm text-[#ff9a91]">{error}</p> : null}
        </div>

        <div className="card p-5">
          <p className="section-kicker text-[0.65rem] uppercase">Processing</p>
          <div className="mt-4 space-y-3">
            {STEP_LABELS.map((label, index) => {
              const active = processing ? index <= processingStep : Boolean(result) && index < STEP_LABELS.length;
              return (
                <div className={`rounded-[8px] border p-3 ${active ? "border-[var(--gold)] bg-[rgba(212,175,55,0.14)]" : "border-[var(--border)] bg-[var(--card)]"}`} key={label}>
                  <p className={`text-sm font-semibold ${active ? "text-[var(--gold-l)]" : "text-[var(--muted)]"}`}>{label}</p>
                </div>
              );
            })}
          </div>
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
              <Field confidence={fieldConfidence.scaffold_required} label="Scaffold Notes" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, scaffold_notes: value } : current))} review={reviewFor("scaffold_required")} value={reviewState.scaffold_notes} />
              <Field confidence={fieldConfidence.safety_notes} label="Safety Notes" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, safety_notes: value } : current))} review={reviewFor("safety_notes")} value={reviewState.safety_notes} />
              <Field confidence={fieldConfidence.measurements} label="Measurements" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, measurements: value } : current))} review={reviewFor("measurements")} value={reviewState.measurements} />
              <Field label="Raw Notes" multiline onChange={(value) => setReviewState((current) => (current ? { ...current, raw_notes: value } : current))} value={reviewState.raw_notes} />
            </div>
            <div className="mt-5 flex flex-wrap gap-3">
              <button className="button-primary" disabled={isPending} onClick={saveReview} type="button">
                {isPending ? "Saving..." : "Save Survey Review"}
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
