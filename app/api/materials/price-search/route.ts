import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { searchMaterialPrices } from "@/lib/materials/priceSearch";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => ({}));
  try { return NextResponse.json({ ok: true, result: await searchMaterialPrices(String(body.query ?? "")) }); }
  catch (error) { return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Price search failed." }, { status: 400 }); }
}
