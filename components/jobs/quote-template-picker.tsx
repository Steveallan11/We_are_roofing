"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { QuoteTemplate } from "@/lib/types";

type Props = { jobId: string; templates: QuoteTemplate[]; hasQuote: boolean; canApply: boolean; onApply: (template: QuoteTemplate) => void; loadError?: boolean };

export function QuoteTemplatePicker({ jobId, templates, hasQuote, canApply, onApply, loadError }: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function useTemplate() {
    const template = templates.find((item) => item.id === selected);
    if (!template) return;
    if (hasQuote) { onApply(template); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/quotes/from-template", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job_id: jobId, template_id: selected }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Unable to create draft.");
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Connection interrupted; check for an existing draft before trying again."); }
    finally { setBusy(false); }
  }
  return <div className="card p-5">
    <label className="label" htmlFor="job-quote-template">Start from a quote template</label>
    <select id="job-quote-template" className="field" value={selected} onChange={(event) => setSelected(event.target.value)}>
      <option value="">Choose a system and type of work</option>
      {templates.map((item) => <option key={item.id} value={item.id}>{item.roof_type} — {item.template_name}{item.id.startsWith("starter-") ? " (starter)" : ""}</option>)}
    </select>
    <p className="mt-3 text-sm text-[var(--muted)]">{hasQuote ? "Loading a template replaces wording in the editor. Prices and email stay as they are. Save and review before approval." : "Creates an unpriced draft. Complete the job details and pricing before approval."}</p>
    {loadError ? <p className="mt-2 text-sm text-amber-400">Saved templates could not be loaded. Starter examples are still available.</p> : null}
    <div className="mt-4 flex flex-wrap gap-3"><button className="button-secondary" type="button" disabled={!selected || busy || !canApply} onClick={useTemplate}>{busy ? "Creating…" : hasQuote ? "Load Wording" : "Create Draft from Template"}</button><Link href="/settings/templates" className="button-ghost">Manage Templates</Link></div>
    {!canApply ? <p className="mt-2 text-sm text-[var(--muted)]">Templates can be loaded into draft quotes only.</p> : null}
    {error ? <p role="alert" className="mt-2 text-sm text-red-400">{error}</p> : null}
  </div>;
}
