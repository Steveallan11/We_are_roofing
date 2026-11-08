import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { isKnowledgeFilePath } from "@/lib/knowledge-files";
import { JOB_DOCUMENTS_BUCKET } from "@/lib/storage";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const path = new URL(request.url).searchParams.get("path") || "";
  if (!isKnowledgeFilePath(path)) {
    return NextResponse.json({ ok: false, error: "Invalid knowledge file path." }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const signed = await supabase.storage.from(JOB_DOCUMENTS_BUCKET).createSignedUrl(path, 60);
  if (signed.error || !signed.data?.signedUrl) {
    return NextResponse.json({ ok: false, error: "Could not open this knowledge file." }, { status: 404 });
  }

  return NextResponse.redirect(signed.data.signedUrl, { headers: { "Cache-Control": "private, no-store" } });
}
