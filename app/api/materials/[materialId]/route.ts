import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { learnPricingFromMaterial } from "@/lib/pricing/learning";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canPersistToSupabase } from "@/lib/workflows";

type Props = {
  params: Promise<{ materialId: string }>;
};

export async function PATCH(request: Request, { params }: Props) {
  const { materialId } = await params;
  const body = await request.json().catch(() => ({}));

  if (!canPersistToSupabase()) return NextResponse.json({ ok: true });

  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const quantity = body.quantity == null ? undefined : Number(body.quantity || 0);
  const unitCost = body.unit_cost == null ? undefined : Number(body.unit_cost || 0);
  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(), origin: "manual"
  };
  for (const key of ["item_name", "category", "unit", "required_status", "notes", "supplier", "estimated_price", "actual_price", "actual_vat_amount", "vat_applicable", "margin_pct"]) {
    if (body[key] !== undefined) payload[key] = body[key];
  }
  if (body.price_source_url !== undefined) {
    try {
      const url = new URL(body.price_source_url);
      if (!["http:", "https:"].includes(url.protocol) || !body.price_checked_at || !body.price_basis?.trim() || typeof body.unit_cost !== "number" || !Number.isFinite(body.unit_cost) || body.unit_cost < 0) throw new Error();
      payload.price_source_url = url.toString();
      payload.price_source_name = String(body.price_source_name || "").slice(0, 250);
      payload.price_basis = String(body.price_basis || "").slice(0, 500);
      payload.price_checked_at = new Date(body.price_checked_at).toISOString();
    } catch { return NextResponse.json({ ok: false, error: "Enter a valid supplier URL, checked date and non-negative unit price." }, { status: 400 }); }
  } else if (unitCost !== undefined || body.item_name !== undefined || body.unit !== undefined) {
    Object.assign(payload, { price_source_url: null, price_source_name: null, price_basis: null, price_checked_at: null });
  }
  if (quantity !== undefined) payload.quantity = quantity;
  if (unitCost !== undefined) payload.unit_cost = unitCost;
  if (quantity !== undefined || unitCost !== undefined) {
    payload.total_cost = (quantity ?? Number(body.current_quantity || 0)) * (unitCost ?? Number(body.current_unit_cost || 0));
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.from("materials").update(payload).eq("id", materialId).select("*").single();
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  if (unitCost !== undefined && data?.unit_cost) {
    const { data: job } = await supabase.from("jobs").select("business_id").eq("id", data.job_id).maybeSingle();
    if (job?.business_id) {
      await learnPricingFromMaterial({
        supabase,
        businessId: String(job.business_id),
        jobId: data.job_id,
        materialId: data.id,
        itemName: data.item_name,
        category: data.category,
        quantity: data.quantity,
        unit: data.unit,
        unitCost: data.unit_cost,
        totalCost: data.total_cost
      });
    }
  }
  return NextResponse.json({ ok: true, material: data });
}

export async function DELETE(_request: Request, { params }: Props) {
  const { materialId } = await params;
  if (!canPersistToSupabase()) return NextResponse.json({ ok: true });

  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("materials").delete().eq("id", materialId);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
