"use client";

import React, { useEffect, useRef, useState } from "react";
import { createRoofReportDraft, parseRoofReportDraft, REPORT_SECTIONS, type RoofReportDraft } from "@/lib/documents/structuredRoofReport";
import type { SurveyRecord } from "@/lib/types";

type Props = {
  jobId: string;
  jobTitle: string;
  propertyAddress: string;
  survey: SurveyRecord;
  evidence: Array<{ id: string; label: string }>;
};

export function StructuredRoofReportEditor({ jobId, jobTitle, propertyAddress, survey, evidence }: Props) {
  const [draft, setDraft] = useState<RoofReportDraft>(() => createRoofReportDraft(jobId, survey));
  const [lastFile, setLastFile] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const current = JSON.stringify(draft);
  const initial = useRef(current);
  const dirty = (lastFile ?? initial.current) !== current;
  const sourceChanged = draft.sourceUpdatedAt !== (survey.updated_at ?? null);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    const guardNavigation = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(target instanceof HTMLAnchorElement) || target.target === "_blank" || target.download) return;
      const destination = new URL(target.href, window.location.href);
      if (destination.origin !== window.location.origin || destination.pathname === window.location.pathname) return;
      if (!window.confirm("This report draft has not been downloaded. Leave and lose the changes?")) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guardNavigation, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", guardNavigation, true); };
  }, [dirty]);

  function saveFile() {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `roof-report-draft-${jobId.replace(/[^a-zA-Z0-9_-]/g, "-")}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setLastFile(current);
    setNotice("Draft file downloaded. Keep it private and import it here to continue editing.");
    setError(null);
  }

  async function loadFile(file: File | undefined) {
    if (!file) return;
    if (dirty && !window.confirm("Replace the current unsaved report draft with the selected file?")) {
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error("The draft file is too large.");
      const parsed = parseRoofReportDraft(JSON.parse(await file.text()), { jobId, surveyId: survey.id, evidenceIds: evidence.map((item) => item.id) });
      setDraft(parsed);
      setLastFile(JSON.stringify(parsed));
      setNotice("Draft loaded from your device. Review it against the current survey before use.");
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error && (caught.message.includes("different job") || caught.message.includes("evidence") || caught.message.includes("too large")) ? caught.message : "This is not a valid roof report draft file.");
      setNotice(null);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="stack">
      <div className="card p-5">
        <p className="font-semibold text-[var(--gold-l)]">Internal draft · not approved for customers</p>
        <p className="mt-2 text-sm text-[var(--muted)]">This draft is held in your browser while this page is open. It is not saved to the job, approved or shared. Download a private draft file to keep your work; it may contain customer information.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button className="button-primary" onClick={saveFile} type="button">Download draft file</button>
          <label className="button-secondary cursor-pointer">Import draft file<input ref={fileRef} accept="application/json,.json" className="sr-only" onChange={(event) => void loadFile(event.target.files?.[0])} type="file" /></label>
        </div>
        <div aria-live="polite" className="mt-3 text-sm">{error ? <p className="text-[#ff9a91]">{error}</p> : null}{notice ? <p className="text-[var(--text)]">{notice}</p> : null}{sourceChanged ? <p className="mt-2 text-[#ffcf7d]">The survey has changed since this draft was started. Compare the draft with the latest survey before using it.</p> : null}{!draft.sourceUpdatedAt || !survey.updated_at ? <p className="mt-2 text-[#ffcf7d]">A survey update time is unavailable, so changes since the draft was started cannot be checked.</p> : null}</div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section aria-label="Edit report sections" className="stack">
          <div className="card p-5"><h2 className="text-xl font-semibold">Edit report</h2><p className="mt-2 text-sm text-[var(--muted)]">The initial text is copied from the saved survey, which may contain AI-generated suggestions. Check every statement against the evidence and fill gaps only when known. Uncheck a section to omit it from the preview.</p></div>
          {draft.sections.map((section) => {
            const definition = REPORT_SECTIONS.find((item) => item.key === section.key)!;
            return <div className="card p-5" key={section.key}>
              <div className="flex flex-wrap items-center justify-between gap-3"><label className="font-semibold" htmlFor={`report-${section.key}`}>{definition.label}</label><label className="flex items-center gap-2 text-sm"><input checked={section.included} onChange={(event) => setDraft((currentDraft) => ({ ...currentDraft, sections: currentDraft.sections.map((item) => item.key === section.key ? { ...item, included: event.target.checked } : item) }))} type="checkbox" /> Include</label></div>
              <p className="mt-2 text-xs text-[var(--muted)]">Starting point: {definition.source}. Edits are not written back to the survey.</p>
              <textarea className="field mt-3 min-h-28" id={`report-${section.key}`} maxLength={250000} onChange={(event) => setDraft((currentDraft) => ({ ...currentDraft, sections: currentDraft.sections.map((item) => item.key === section.key ? { ...item, text: event.target.value } : item) }))} placeholder="Not recorded — enter only confirmed information" value={section.text} />
            </div>;
          })}
          <fieldset className="card p-5"><legend className="font-semibold">Evidence references</legend><p className="mb-3 text-sm text-[var(--muted)]">Select up to 100 existing job photos to reference in this draft. The draft lists their labels; it does not embed or publish the images.</p>{evidence.length ? <div className="space-y-3">{evidence.map((item) => <label className="flex items-start gap-3 text-sm" key={item.id}><input checked={draft.evidenceIds.includes(item.id)} disabled={!draft.evidenceIds.includes(item.id) && draft.evidenceIds.length >= 100} onChange={(event) => setDraft((currentDraft) => ({ ...currentDraft, evidenceIds: event.target.checked ? [...currentDraft.evidenceIds, item.id] : currentDraft.evidenceIds.filter((id) => id !== item.id) }))} type="checkbox" />{item.label}</label>)}</div> : <p className="text-sm text-[var(--muted)]">No job photos available.</p>}</fieldset>
        </section>

        <section aria-label="Internal report preview" className="card self-start p-5 xl:sticky xl:top-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--gold-l)]">Internal preview · draft</p>
          <h2 className="mt-3 text-2xl font-bold">Roof survey report</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">{jobTitle}<br />{propertyAddress}</p>
          {draft.sections.filter((section) => section.included).map((section) => <div className="mt-6" key={section.key}><h3 className="font-semibold">{REPORT_SECTIONS.find((item) => item.key === section.key)?.label}</h3><p className="mt-2 whitespace-pre-wrap text-sm text-[var(--text)]">{section.text.trim() || "Not recorded"}</p></div>)}
          {draft.evidenceIds.length ? <div className="mt-6"><h3 className="font-semibold">Selected evidence references</h3><ul className="mt-2 list-disc pl-5 text-sm">{draft.evidenceIds.map((id) => <li key={id}>{evidence.find((item) => item.id === id)?.label ?? "Unavailable evidence"}</li>)}</ul></div> : null}
        </section>
      </div>
    </div>
  );
}
