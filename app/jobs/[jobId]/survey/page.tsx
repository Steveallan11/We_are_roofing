import Link from "next/link";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { PhotoUploadButton } from "@/components/forms/photo-upload";
import { AppShell } from "@/components/layout/app-shell";
import { SurveyForm } from "@/components/forms/survey-form";
import { SurveyImportPanel } from "@/components/forms/SurveyImportPanel";
import { SurveyTypePicker } from "@/components/survey/SurveyTypePicker";
import { getJobBundle } from "@/lib/data";

type Props = {
  params: Promise<{ jobId: string }>;
};

export default async function SurveyPage({ params }: Props) {
  const { jobId } = await params;
  const bundle = await getJobBundle(jobId);
  if (!bundle) notFound();
  const roofSurveyHref = `/jobs/${bundle.job.id}/roof-survey` as Route;

  return (
    <AppShell
      title="Site Survey"
      subtitle="Capture the details needed for quoting and job overview: condition, measurements, access, likely cause, and what the customer is expecting."
      actions={
        <>
          <Link className="button-ghost" href={`/jobs/${bundle.job.id}`}>
            Back to Job
          </Link>
        </>
      }
    >
      <div className="stack">
        <div className="card p-5">
          <p className="section-kicker text-[0.65rem] uppercase">Site visit</p>
          <h2 className="mt-2 text-lg font-semibold">{bundle.customer.full_name}</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">{bundle.job.property_address}</p>
          <p className="mt-1 text-sm text-[var(--muted)]">{bundle.job.job_ref ?? "Job reference pending"}{bundle.survey?.updated_at ? ` · Last saved ${new Date(bundle.survey.updated_at).toLocaleString("en-GB", { timeZone: "Europe/London" })}` : " · No survey saved yet"}</p>
          <a className="button-primary mt-4" href="#survey-form">Continue manual survey</a>
          {process.env.STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED === "true" && bundle.survey ? <Link className="button-secondary mt-4 ml-2" href={`/jobs/${bundle.job.id}/survey/report/edit` as Route}>Edit roof report draft</Link> : null}
          <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-[var(--gold-l)]">Other survey methods and job details</summary>
          <div className="mt-4"><SurveyTypePicker jobId={bundle.job.id} /></div>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-[var(--border)] p-4">
              <p className="label">Job Number</p>
              <p className="text-white">{bundle.job.job_ref ?? "WR-J-TBC"}</p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] p-4">
              <p className="label">Roof Type</p>
              <p className="text-white">{bundle.job.roof_type ?? "Unknown"}</p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] p-4">
              <p className="label">Job Type</p>
              <p className="text-white">{bundle.job.job_type ?? "Unknown"}</p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] p-4">
              <p className="label">Customer</p>
              <p className="text-white">{bundle.customer.full_name}</p>
            </div>
          </div>
          </details>
        </div>

        <details className="card p-5"><summary className="cursor-pointer font-semibold">Fill survey from an existing roof report</summary><div className="mt-4"><SurveyImportPanel
          jobId={bundle.job.id}
          documents={bundle.documents
            .filter((document) => ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(document.mime_type ?? ""))
            .map((document) => ({ id: document.id, display_name: document.display_name, mime_type: document.mime_type, document_type: document.document_type }))}
        /></div></details>

        <div className="card overflow-hidden" id="survey-form">
          <div className="flex border-b border-[var(--border)]">
            <div className="border-b-2 border-[var(--gold)] px-5 py-3 text-sm font-bold text-[var(--gold)]">Survey Form</div>
            <Link className="border-b-2 border-transparent px-5 py-3 text-sm font-semibold text-[var(--text-faint)] transition hover:text-[var(--gold)]" href={roofSurveyHref}>
              Roof Map
            </Link>
          </div>
          <div className="border-b border-[var(--border)] bg-black/10 p-5">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,560px)] lg:items-start">
              <div>
                <p className="section-kicker text-[0.65rem] uppercase">Supporting Photos</p>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Add site photos while you fill out the survey. They stay on the job file and give the quote/review process better context.
                </p>
              </div>
              <PhotoUploadButton jobId={bundle.job.id} />
            </div>
          </div>
          <SurveyForm
            key={bundle.survey?.updated_at ?? "new-survey"}
            initialSurvey={bundle.survey}
            jobId={bundle.job.id}
            roofType={(bundle.job.roof_type as "Flat" | "Pitched" | "Slate" | "Tile" | "Fascia" | "Chimney" | "Mixed" | "Other") ?? "Other"}
            surveyType={(bundle.survey?.survey_type as "Flat Roof" | "Pitched / Tiled" | "Fascias / Soffits / Gutters" | "Chimney / Lead" | "Other / Misc") ?? "Other / Misc"}
          />
        </div>
      </div>
    </AppShell>
  );
}
