import Link from "next/link";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/primitives";
import { QuoteEditor } from "@/components/jobs/quote-editor";
import { QuickQuoteButton } from "@/components/jobs/QuickQuoteButton";
import { QUICK_QUOTE_MODEL, quickQuoteIssue } from "@/lib/quotes/quickQuote";
import { AppShell } from "@/components/layout/app-shell";
import { QuoteActions } from "@/components/jobs/quote-actions";
import { StatusPill } from "@/components/ui/status-pill";
import { getJobBundle, getJobLabourPlan, getPricingRules } from "@/lib/data";
import { getJobDocumentHref } from "@/lib/documents";
import { pricingRulesToRateCard } from "@/lib/pricing/rateCard";
import { buildQuoteOptionPriceSummary, getOptionTotal, getQuotePipelineValue, isQuoteFromOptionValue } from "@/lib/quotes/value";
import { getLatestRoofSurvey } from "@/lib/roof-surveys";
import { currency } from "@/lib/utils";
import { STARTER_TEMPLATES } from "@/lib/quotes/templates";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canPersistToSupabase } from "@/lib/workflows";
import type { QuoteTemplate } from "@/lib/types";

type Props = {
  params: Promise<{ jobId: string }>;
  searchParams?: Promise<{ prefill?: string; surveyId?: string }>;
};

export default async function QuotePage({ params, searchParams }: Props) {
  const { jobId } = await params;
  const query = searchParams ? await searchParams : undefined;
  const [bundle, pricingRules, roofSurvey, labourPlan] = await Promise.all([getJobBundle(jobId), getPricingRules(), getLatestRoofSurvey(jobId), getJobLabourPlan(jobId)]);
  if (!bundle) notFound();
  const templatesResult = canPersistToSupabase()
    ? await createSupabaseAdminClient().from("quote_templates").select("*").eq("business_id", bundle.business.id).order("template_name")
    : { data: [], error: null };
  const templates = [...STARTER_TEMPLATES, ...((templatesResult.data ?? []) as QuoteTemplate[])];

  const quote = bundle.quote ?? null;
  const quickIssue = quote ? quickQuoteIssue(quote) : null;
  const savedRateRules = pricingRules.filter((rule) => rule.rule_name && rule.flat_adjustment != null && rule.active !== false);
  const rateCard = savedRateRules.length ? pricingRulesToRateCard(savedRateRules) : [];
  const displayQuoteRef = quote?.quote_ref ?? "No Draft Yet";
  const displayStatus = quote?.status ?? "Draft";
  const visibleCostBreakdown = quote?.cost_breakdown.filter((line) => Number(line.cost ?? 0) > 0) ?? [];
  const hiddenZeroLineCount = quote ? quote.cost_breakdown.length - visibleCostBreakdown.length : 0;
  const displayQuoteValue = quote ? (getQuotePipelineValue(quote) ?? 0) : 0;

  return (
    <AppShell
      title="Quote Review"
      subtitle="Review the saved quote, approve it when the wording and totals are right, then send it to the customer."
      actions={<QuoteActions customerEmail={bundle.customer.email} customerName={bundle.customer.full_name} documents={bundle.documents} jobId={bundle.job.id} jobTitle={bundle.job.job_title} quote={quote} />}
    >
      <div className="mb-4 lg:hidden">
        <Button variant="ghost" size="md" fullWidth asChild>
          <Link href={(`/jobs/${bundle.job.id}` as Route)}>Back to Job File</Link>
        </Button>
      </div>
      <section className="page-grid">
        <div className="stack">
          {!quote && process.env.QUICK_QUOTE_ENABLED === "true" ? <QuickQuoteButton jobId={bundle.job.id} /> : null}
          {query?.prefill === "roof-survey" ? (
            <div className="card border-[var(--gold)]/40 bg-[var(--gold)]/5 p-4">
              <p className="text-sm text-[var(--gold-l)]">Pre-populated from roof survey takeoff. Add rates, waste factors, and final wording to complete the quote.</p>
            </div>
          ) : null}
          <div className="card p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="section-kicker text-[0.65rem] uppercase">{bundle.job.job_ref ?? "WR-J-TBC"} · {displayQuoteRef}</p>
                <h2 className="mt-2 font-condensed text-3xl text-white">{bundle.customer.full_name}</h2>
                <p className="mt-2 text-sm text-[var(--muted)]">{bundle.job.property_address}</p>
              </div>
              <StatusPill status={displayStatus} />
            </div>

            <div className="gold-divider my-5" />

            {quote ? (
              <div className="space-y-5 text-sm leading-7 text-[var(--text)]">
                <section>
                  <h3 className="font-condensed text-2xl text-[var(--gold-l)]">Roof Report</h3>
                  <p className="mt-2">{quote.roof_report}</p>
                </section>
                <section>
                  <h3 className="font-condensed text-2xl text-[var(--gold-l)]">Scope of Works</h3>
                  <p className="mt-2 whitespace-pre-line">{quote.scope_of_works}</p>
                </section>
                <section>
                  <h3 className="font-condensed text-2xl text-[var(--gold-l)]">Guarantee</h3>
                  <p className="mt-2">{quote.guarantee_text}</p>
                </section>
                <section>
                  <h3 className="font-condensed text-2xl text-[var(--gold-l)]">Terms</h3>
                  <p className="mt-2">{quote.terms}</p>
                </section>
              </div>
            ) : (
              <div className="rounded-2xl border border-[var(--border)] p-4 text-sm text-[var(--muted)]">
                No saved quote draft yet. {process.env.QUICK_QUOTE_ENABLED === "true" ? "Start a Quick Quote above, or use Create Quote if a survey has been saved." : "Use Create Quote to generate a draft from the saved survey."}
              </div>
            )}
          </div>

          <QuoteEditor key={quote?.id ?? "new"} jobId={bundle.job.id} labourPlan={labourPlan} quote={quote} rateCard={rateCard} roofSurvey={roofSurvey} templates={templates} templateLoadError={Boolean(templatesResult.error)} />
        </div>

        <aside className="stack">
          <div className="card p-5">
            <p className="section-kicker text-[0.65rem] uppercase">Cost Breakdown</p>
            {quote ? (
              <>
                <div className="mt-4 space-y-3">
                  {visibleCostBreakdown.map((line) => (
                    <div className="flex items-start justify-between gap-3 rounded-2xl border p-3" key={line.item}>
                      <div>
                        <p className="font-semibold text-white">{line.item}</p>
                        <p className="mt-1 text-xs text-[var(--muted)]">{line.notes}</p>
                      </div>
                      <p className="font-display text-2xl text-[var(--gold-l)]">{currency(line.cost)}</p>
                    </div>
                  ))}
                  {visibleCostBreakdown.length === 0 ? (
                    <div className="rounded-2xl border border-[var(--gold)]/35 bg-[var(--gold)]/10 p-3 text-sm text-[var(--gold-l)]">
                      All current line items are still at 0. Add pricing in the editor or Rate Card before sending this quote.
                    </div>
                  ) : null}
                </div>
                {hiddenZeroLineCount > 0 ? (
                  <div className="mt-3 rounded-2xl border border-[var(--gold)]/35 bg-[var(--gold)]/10 p-3 text-sm text-[var(--gold-l)]">
                    {hiddenZeroLineCount} unpriced line item{hiddenZeroLineCount === 1 ? "" : "s"} hidden from the customer view.{" "}
                    <Link className="underline-offset-4 hover:underline" href={"/settings/rates" as Route}>
                      Open the Rate Card
                    </Link>
                    .
                  </div>
                ) : null}
                <div className="gold-divider my-4" />
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">Subtotal</span>
                    <span>{currency(quote.subtotal)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">VAT</span>
                    <span>{currency(quote.vat_amount)}</span>
                  </div>
                  <div className="flex items-center justify-between font-semibold text-[var(--gold-l)]">
                    <span>{isQuoteFromOptionValue(quote) ? "From" : "Total"}</span>
                    <span>{currency(displayQuoteValue)}</span>
                  </div>
                </div>
                {quote.options?.length ? (
                  <div className="mt-4 space-y-3">
                    {quote.options.map((option) => (
                      <div className="rounded-2xl border border-[var(--border)] bg-black/20 p-3 text-sm" key={option.id}>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold text-white">{option.label}</p>
                            {option.recommended ? <p className="mt-1 text-xs font-bold uppercase tracking-[0.14em] text-[var(--gold)]">Recommended</p> : null}
                          </div>
                          <span className="shrink-0 font-semibold text-[var(--gold-l)]">{currency(getOptionTotal(option) ?? 0)}</span>
                        </div>
                        <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-3 text-xs">
                          {buildQuoteOptionPriceSummary(option).map((row) => (
                            <div className="space-y-1" key={row.id}>
                              <div className="flex justify-between gap-3 text-[var(--text)]">
                                <span>{row.label}</span>
                                <span className="font-semibold text-white">{currency(row.net)}</span>
                              </div>
                              <div className="flex justify-between gap-3 text-[var(--muted)]">
                                <span>{row.vatLabel}</span>
                                <span>{currency(row.vat)}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="mt-4 text-sm text-[var(--muted)]">The pricing breakdown will appear here once the first quote draft has been created.</p>
            )}
          </div>

          {quote ? (
            <div className="card p-5">
              <p className="section-kicker text-[0.65rem] uppercase">{quote.model_name === QUICK_QUOTE_MODEL ? "Draft Review" : "AI Review"}</p>
              <div className="mt-4 space-y-3 text-sm">
                {quote.model_name !== QUICK_QUOTE_MODEL ? <p>
                  <span className="text-[var(--muted)]">Confidence:</span> {quote.confidence}
                </p> : <p>Manual draft. Check all wording and prices before approval.</p>}
                {quickIssue ? <p className="text-[var(--gold-l)]">{quickIssue}</p> : null}
                <div>
                  <p className="text-[var(--muted)]">Missing Info</p>
                  <ul className="mt-2 space-y-1 text-[var(--text)]">
                    {quote.missing_info.length > 0 ? quote.missing_info.map((item) => <li key={item}>- {item}</li>) : <li>- {quote.model_name === QUICK_QUOTE_MODEL ? "No missing information listed" : "No blocking gaps found"}</li>}
                  </ul>
                </div>
                <div>
                  <p className="text-[var(--muted)]">Pricing Notes</p>
                  <ul className="mt-2 space-y-1 text-[var(--text)]">
                    {quote.pricing_notes.length > 0 ? quote.pricing_notes.map((item) => <li key={item}>- {item}</li>) : <li>- No extra pricing notes</li>}
                  </ul>
                </div>
              </div>
            </div>
          ) : null}

          <div className="card p-5">
            <p className="section-kicker text-[0.65rem] uppercase">Quote Documents</p>
            <div className="mt-4 space-y-3">
              {bundle.documents.filter((document) => document.quote_id === quote?.id).length > 0 ? (
                bundle.documents
                  .filter((document) => document.quote_id === quote?.id)
                  .map((document) => (
                    <div className="rounded-2xl border p-3" key={document.id}>
                      <p className="font-semibold text-white">{document.display_name}</p>
                      <p className="mt-1 text-xs text-[var(--muted)]">{document.document_type}</p>
                      <a className="mt-2 inline-flex text-sm text-[var(--gold-l)] underline-offset-4 hover:underline" href={getJobDocumentHref(document)} target="_blank">
                        Open document
                      </a>
                    </div>
                  ))
              ) : (
                <p className="text-sm text-[var(--muted)]">Generate the first document snapshot to keep the quote inside the job file.</p>
              )}
            </div>
          </div>

          <div className="flex gap-3">
            <Link className="button-ghost" href={`/jobs/${bundle.job.id}`}>
              Back to Job
            </Link>
          </div>
        </aside>
      </section>
    </AppShell>
  );
}
