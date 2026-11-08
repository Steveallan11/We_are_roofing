"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function QuickQuoteButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function createDraft() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/quotes/quick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job_id: jobId }) });
      const result = await response.json();
      if (!response.ok || !result.ok) { setError(result.error || "Unable to create the draft."); return; }
      router.refresh();
    } catch {
      setError("Connection interrupted. Check for an existing draft before trying again.");
    } finally { setBusy(false); }
  }
  return <div className="card p-5">
    <h2 className="font-condensed text-2xl text-[var(--text-primary)]">Quick Quote</h2>
    <p className="mt-2 text-sm text-[var(--muted)]">Start a blank draft for this job without a survey. Add the work, agreed prices and applicable terms in the quote editor, then review before approval.</p>
    <button className="button-primary mt-4 min-h-11" disabled={busy} onClick={createDraft} type="button">{busy ? "Creating draft…" : "Start Quick Quote"}</button>
    {error ? <p role="alert" className="mt-3 text-sm text-red-400">{error}</p> : null}
  </div>;
}
