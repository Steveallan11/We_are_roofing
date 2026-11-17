import { isPriceToBeConfirmed } from "@/lib/quotes/provisional";
import type { CostLineItem, QuoteRecord } from "@/lib/types";

export const QUICK_QUOTE_MODEL = "manual-quick-quote";

// Only applies to manual Quick Quotes; existing quote workflows retain their rules.
export function quickQuoteIssue(quote: QuoteRecord): string | null {
  if (quote.model_name !== QUICK_QUOTE_MODEL) return null;
  if ([quote.roof_report, quote.scope_of_works, quote.guarantee_text, quote.exclusions, quote.terms].some((text) => /\[[^\]\n]+\]/.test(text ?? ""))) return "Complete the bracketed template placeholders before approval.";
  if (!quote.scope_of_works?.trim()) return "Add and save the scope of works before approving this Quick Quote.";
  if (quote.missing_info?.some((item) => item.trim())) return "Resolve the missing information before approving or sending this Quick Quote.";
  const options = quote.options ?? [];
  const groups: CostLineItem[][] = quote.customer_pricing_mode === "options"
    ? options.map((option) => option.cost_breakdown ?? [])
    : [quote.cost_breakdown ?? []];
  if (groups.length === 0 || groups.some((lines) => lines.length === 0 || lines.some((line) =>
    !line.item?.trim() || !Number.isFinite(Number(line.cost)) || Number(line.cost) <= 0 || isPriceToBeConfirmed(line)
  ))) return "Add and save a confirmed price for every Quick Quote item before approving or sending.";
  return null;
}
