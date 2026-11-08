import React from "react";
import Link from "next/link";
import type { Route } from "next";

type Props = {
  jobId: string;
  hasSurvey: boolean;
  hasQuote: boolean;
  quickQuoteEnabled?: boolean;
};

const linkClass = "group flex min-h-11 flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 transition hover:border-[var(--gold)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gold)]";

export function JobWorkflowChoices({ jobId, hasSurvey, hasQuote, quickQuoteEnabled = false }: Props) {
  return (
    <section aria-labelledby="job-workflow-heading" className="card p-4 sm:p-5">
      <p className="section-kicker text-[0.65rem] uppercase">Job workspace</p>
      <h2 className="mt-2 font-condensed text-2xl text-[var(--text-primary)]" id="job-workflow-heading">Choose how to continue</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">These actions use the customer and job you are viewing.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <Link className={linkClass} href={`/jobs/${jobId}/survey` as Route}>
          <span className="font-semibold text-[var(--text-primary)]">Detailed survey <span aria-hidden="true">→</span></span>
          <span className="mt-1 text-sm text-[var(--muted)]">Record the roof condition, measurements and recommended work.</span>
        </Link>
        <Link className={linkClass} href={`/jobs/${jobId}/survey/video` as Route}>
          <span className="font-semibold text-[var(--text-primary)]">AI video survey <span aria-hidden="true">→</span></span>
          <span className="mt-1 text-sm text-[var(--muted)]">Capture or upload video, then review the suggested survey details.</span>
        </Link>
        <Link className={linkClass} href={`/jobs/${jobId}/quote` as Route}>
          <span className="font-semibold text-[var(--text-primary)]">{hasQuote ? "Review quote" : quickQuoteEnabled ? "Quick Quote" : "Quote workspace"} <span aria-hidden="true">→</span></span>
          <span className="mt-1 text-sm text-[var(--muted)]">{hasQuote ? "Open the saved quote and review its wording and prices." : quickQuoteEnabled ? "Start a manual quote using this job, with or without a survey." : hasSurvey ? "Create a quote draft from the saved survey." : "A saved survey is currently needed to create the first draft."}</span>
        </Link>
      </div>
      {!quickQuoteEnabled && !hasSurvey && !hasQuote ? <p className="mt-4 text-sm text-[var(--muted)]">Quick Quote without a survey is not available yet.</p> : null}
    </section>
  );
}
