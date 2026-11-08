import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { StructuredRoofReportEditor } from "@/components/documents/StructuredRoofReportEditor";
import { requireAdminSession } from "@/lib/auth";
import { getJobBundle } from "@/lib/data";

export default async function EditRoofReportPage({ params }: { params: Promise<{ jobId: string }> }) {
  if (process.env.STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED !== "true") notFound();
  await requireAdminSession();
  const { jobId } = await params;
  const bundle = await getJobBundle(jobId);
  if (!bundle) notFound();

  return <AppShell title="Roof Report Draft" subtitle="Review and shape a structured draft from the saved survey." actions={<Link className="button-ghost" href={`/jobs/${jobId}/survey`}>Back to survey</Link>} wide>
    {bundle.survey ? <StructuredRoofReportEditor
      jobId={jobId}
      jobTitle={bundle.job.job_title}
      propertyAddress={bundle.job.property_address}
      survey={{
        id: bundle.survey.id, job_id: bundle.survey.job_id,
        updated_at: bundle.survey.updated_at, problem_observed: bundle.survey.problem_observed,
        roof_condition: bundle.survey.roof_condition, measurements: bundle.survey.measurements,
        access_notes: bundle.survey.access_notes, safety_notes: bundle.survey.safety_notes,
        recommended_works: bundle.survey.recommended_works, scaffold_required: bundle.survey.scaffold_required,
        no_photo_confirmation: bundle.survey.no_photo_confirmation
      }}
      evidence={bundle.photos.map((photo, index) => ({ id: photo.id, label: `${photo.photo_type}${photo.caption ? ` — ${photo.caption}` : ` photo ${index + 1}`}` }))}
    /> : <div className="card p-5"><p>Save a survey before starting a roof report draft.</p><Link className="button-primary mt-4" href={`/jobs/${jobId}/survey`}>Open survey</Link></div>}
  </AppShell>;
}
