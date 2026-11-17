import { requireAdminApi } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getBusiness } from "@/lib/data";
import { templateFields } from "@/lib/quotes/templates";

export async function POST(request: Request) {
  try {
    const auth = await requireAdminApi();
    if (!auth.ok) return auth.response;

    const business = await getBusiness();
    const parsed = templateFields.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ ok: false, error: "Enter a name, roofing system and scope of works." }, { status: 400 });
    const body = parsed.data;

    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("quote_templates")
      .insert({
        business_id: business.id,
        roof_type: body.roof_type,
        job_type: body.job_type || null,
        template_name: body.template_name,
        roof_report_template: body.roof_report_template || null,
        scope_of_works_template: body.scope_of_works_template || null,
        guarantee_override: body.guarantee_override || null,
        exclusions_override: body.exclusions_override || null,
        terms_override: body.terms_override || null
      })
      .select()
      .single();

    if (error) {
      console.error("Error creating template:", error);
      return Response.json({ ok: false, error: error.message }, { status: 400 });
    }

    return Response.json({ ok: true, template: data });
  } catch (err) {
    console.error("Quote template API error:", err);
    return Response.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return Response.json({ ok: false, error: "Choose a saved template." }, { status: 400 });
  const parsed = templateFields.safeParse(body?.template);
  if (!parsed.success) return Response.json({ ok: false, error: "Enter a name, roofing system and scope of works." }, { status: 400 });
  const business = await getBusiness();
  const { data, error } = await createSupabaseAdminClient().from("quote_templates").update({ ...parsed.data, updated_at: new Date().toISOString() }).eq("id", id).eq("business_id", business.id).select().maybeSingle();
  if (error) return Response.json({ ok: false, error: "Unable to save template. Check the name is unique for this system." }, { status: 400 });
  if (!data) return Response.json({ ok: false, error: "Template not found." }, { status: 404 });
  return Response.json({ ok: true, template: data });
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireAdminApi();
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return Response.json({ ok: false, error: "Template ID required" }, { status: 400 });
    }

    const supabase = createSupabaseAdminClient();
    const { error } = await supabase
      .from("quote_templates")
      .delete()
      .eq("id", id);

    if (error) {
      console.error("Error deleting template:", error);
      return Response.json({ ok: false, error: error.message }, { status: 400 });
    }

    return Response.json({ ok: true });
  } catch (err) {
    console.error("Quote template delete API error:", err);
    return Response.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}
