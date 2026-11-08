import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { AssistantRouteContext, ToolExecutionResult } from "@/lib/assistant/types";
import { searchMaterialPrices } from "./priceSearch";

const fields = z.object({
  item_name: z.string().trim().min(1).max(250).optional(), category: z.string().trim().min(1).max(100).optional(),
  quantity: z.number().finite().min(0).max(1000000).optional(), unit: z.string().trim().min(1).max(100).optional(),
  required_status: z.enum(["Definitely Needed", "May Be Needed", "Check On Site", "Optional"]).optional(),
  notes: z.string().max(5000).optional(), supplier: z.string().max(250).nullable().optional(),
  unit_cost: z.number().finite().min(0).max(1000000).nullable().optional(), vat_applicable: z.boolean().optional(),
  price_source_url: z.string().url().max(2000).refine((url) => /^https?:\/\//i.test(url)).nullable().optional(),
  price_source_name: z.string().max(250).nullable().optional(), price_basis: z.string().max(500).nullable().optional(),
  price_checked_at: z.string().datetime({ offset: true }).nullable().optional()
}).strict();

export async function executeMaterialTool(name: string, input: Record<string, unknown>, context?: AssistantRouteContext): Promise<ToolExecutionResult> {
  if (!context?.businessId) throw new Error("An authenticated workspace is required.");
  if (name === "search_material_prices") {
    const result = await searchMaterialPrices(String(input.query ?? ""));
    return { ok: true, summary: "Price research returned. Check the linked supplier pages and pack/VAT basis before applying a price.", data: result };
  }
  const jobRef = z.string().trim().min(1).max(50).parse(input.job_ref);
  const db = createSupabaseAdminClient();
  const { data: job, error: jobError } = await db.from("jobs").select("id,job_ref").eq("business_id", context.businessId).eq("job_ref", jobRef).maybeSingle();
  if (jobError || !job) throw new Error("Job not found in this workspace.");
  if (name === "get_job_materials") {
    const { data, error } = await db.from("materials").select("*").eq("job_id", job.id).order("created_at");
    if (error) throw new Error(error.message);
    return { ok: true, summary: `Found ${(data ?? []).length} materials for ${jobRef}.`, data: { job_ref: jobRef, materials: data ?? [] } };
  }
  if (name === "add_job_material") {
    const values = fields.parse(input.material);
    if (!values.item_name) throw new Error("Material name is required.");
    if (values.price_source_url && (values.unit_cost == null || !values.price_checked_at || !values.price_basis)) throw new Error("A sourced price needs a unit cost, checked date and product/pack/VAT basis.");
    const quantity = values.quantity ?? 1;
    const { data, error } = await db.from("materials").insert({ job_id: job.id, quote_id: null, category: "General", unit: "item", required_status: "Check On Site", notes: "", ...values, quantity, total_cost: values.unit_cost == null ? null : quantity * values.unit_cost }).select("*").single();
    if (error || !data) throw new Error(error?.message ?? "Material could not be added.");
    return { ok: true, summary: `Added ${data.item_name} to ${jobRef}.`, data };
  }
  const id = z.string().uuid().parse(input.material_id);
  const expected = z.string().datetime({ offset: true }).parse(input.expected_updated_at);
  const { data: current, error: readError } = await db.from("materials").select("*").eq("job_id", job.id).eq("id", id).maybeSingle();
  if (readError || !current) throw new Error("Material not found on this job.");
  if (current.updated_at !== expected) throw new Error("This material changed. Reload the list before editing it.");
  if (name === "remove_job_material") {
    const { data, error } = await db.from("materials").delete().eq("job_id", job.id).eq("id", id).eq("updated_at", expected).select("id");
    if (error || !data?.length) throw new Error(error?.message ?? "This material changed. Reload the list.");
    return { ok: true, summary: `Removed ${current.item_name} from ${jobRef}.` };
  }
  if (name !== "update_job_material") throw new Error("Unknown material action.");
  const values = fields.parse(input.changes);
  if (!Object.keys(values).length) throw new Error("Provide at least one change.");
  const patch: Record<string, unknown> = { ...values, origin: "manual", updated_at: new Date().toISOString() };
  if (("unit_cost" in values || "item_name" in values || "unit" in values) && !("price_source_url" in values)) Object.assign(patch, { price_source_url: null, price_source_name: null, price_checked_at: null, price_basis: null });
  const sourceUrl = "price_source_url" in patch ? patch.price_source_url : current.price_source_url;
  const checkedAt = "price_checked_at" in patch ? patch.price_checked_at : current.price_checked_at;
  const unitCost = "unit_cost" in values ? values.unit_cost : current.unit_cost;
  const basis = "price_basis" in patch ? patch.price_basis : current.price_basis;
  if (sourceUrl && (unitCost == null || !checkedAt || !basis)) throw new Error("A sourced price needs a unit cost, checked date and product/pack/VAT basis.");
  if ("quantity" in values || "unit_cost" in values) patch.total_cost = unitCost == null ? null : Number(values.quantity ?? current.quantity) * Number(unitCost);
  const { data, error } = await db.from("materials").update(patch).eq("job_id", job.id).eq("id", id).eq("updated_at", expected).select("*").maybeSingle();
  if (error || !data) throw new Error(error?.message ?? "This material changed. Reload the list before editing it.");
  return { ok: true, summary: `Updated ${data.item_name} on ${jobRef}.`, data };
}
