import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { createActivity } from "@/lib/activity/createActivity";
import { findOrCreateConversation } from "@/lib/comms/findOrCreateConversation";
import { getJobBundle } from "@/lib/data";
import { quoteSentEmail } from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/sendEmail";
import { persistQuoteArtifacts } from "@/lib/quote-engine";
import { sendSMS, SMS_TEMPLATES } from "@/lib/sms/sendSMS";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canPersistToSupabase } from "@/lib/workflows";
import { createQuotePublicToken } from "@/lib/public-quote";
import { getQuotePipelineValue } from "@/lib/quotes/value";
import { cleanCustomerEmailBody, DEFAULT_QUOTE_EMAIL_MESSAGE } from "@/lib/quotes/email";
import type { JobDocumentRecord } from "@/lib/types";
import { quickQuoteIssue } from "@/lib/quotes/quickQuote";

type Props = {
  params: Promise<{ quoteId: string }>;
};

export async function POST(request: Request, { params }: Props) {
  const { quoteId } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    to_email?: string;
    subject?: string;
    body?: string;
    email_customer_name?: string;
    attachment_document_ids?: string[];
    include_roof_plan?: boolean;
    roof_plan_document_id?: string | null;
    test?: boolean;
  };
  const isTestSend = body.test === true;

  if (!canPersistToSupabase()) {
    return NextResponse.json({
      ok: true,
      quoteId,
      message: "Quote send preview completed.",
      next_job_status: "Quote Sent",
      next_quote_status: "Sent"
    });
  }

  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const supabase = createSupabaseAdminClient();
  const { data: quote, error } = await supabase.from("quotes").select("*").eq("id", quoteId).single();
  if (error || !quote) {
    return NextResponse.json({ ok: false, error: error?.message ?? "Unable to load quote." }, { status: 500 });
  }

  if (quote.status !== "Approved" && quote.status !== "Sent") {
    return NextResponse.json({ ok: false, error: "Quote must be approved before it can be sent." }, { status: 400 });
  }
  const quickIssue = quickQuoteIssue(quote);
  if (quickIssue) return NextResponse.json({ ok: false, error: quickIssue }, { status: 400 });

  const bundle = await getJobBundle(quote.job_id);
  if (!bundle) {
    return NextResponse.json({ ok: false, error: "Related job bundle not found." }, { status: 404 });
  }

  const toEmail = body.to_email?.trim() || bundle.customer.email?.trim();
  if (!toEmail) {
    return NextResponse.json(
      { ok: false, error: "NO_EMAIL", message: isTestSend ? "Enter an email address for the test send." : "No customer email is saved for this job yet." },
      { status: 400 }
    );
  }

  const subject = body.subject?.trim() || quote.customer_email_subject || `Your We Are Roofing quotation - ${quote.quote_ref}`;
  const messageBody = cleanCustomerEmailBody(body.body?.trim()) || DEFAULT_QUOTE_EMAIL_MESSAGE;
  const emailCustomerName = body.email_customer_name?.trim() || bundle.customer.full_name;

  const artifacts = await persistQuoteArtifacts(supabase, { ...bundle, quote }, quote);
  const selectedRoofPlanDocumentId = body.roof_plan_document_id?.trim() || null;
  if (body.include_roof_plan) {
    if (!selectedRoofPlanDocumentId) {
      return NextResponse.json({ ok: false, error: "Choose the roof plan document you want linked inside the quote." }, { status: 400 });
    }

    const roofPlanPromise = isTestSend
      ? validateRoofPlanDocument(supabase, quote.job_id, selectedRoofPlanDocumentId)
      : linkExistingRoofPlanDocument(supabase, quote.job_id, quoteId, selectedRoofPlanDocumentId);
    const roofPlanResult = await roofPlanPromise.catch((roofPlanError) => ({
      error: roofPlanError instanceof Error ? roofPlanError.message : "Could not prepare the selected roof plan document."
    }));
    if ("error" in roofPlanResult) {
      return NextResponse.json({ ok: false, error: roofPlanResult.error }, { status: 400 });
    }
  } else if (!isTestSend) {
    await supabase.from("quote_attachments").delete().eq("quote_id", quoteId).eq("attachment_type", "inline_quote_roof_plan");
  }

  const extraAttachmentsResult = await buildDocumentAttachments(supabase, quote.job_id, body.attachment_document_ids ?? []).catch((attachmentError) => ({
    error: attachmentError instanceof Error ? attachmentError.message : "Could not prepare selected attachments."
  }));
  if ("error" in extraAttachmentsResult) {
    return NextResponse.json({ ok: false, error: extraAttachmentsResult.error }, { status: 400 });
  }
  const extraAttachments = extraAttachmentsResult;

  const appUrl = getAppUrl();
  const publicToken = quote.public_token || createQuotePublicToken();
  let quoteUrl = `${appUrl}/quote/${quoteId}?token=${encodeURIComponent(publicToken)}`;

  if (!quote.public_token) {
    const { error: tokenError } = await supabase
      .from("quotes")
      .update({
        public_token: publicToken,
        public_token_created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq("id", quoteId);

    if (tokenError && /public_token|schema cache/i.test(tokenError.message)) {
      console.warn("Quote public token columns are not available yet. Falling back to legacy quote link until migration runs.");
      quoteUrl = `${appUrl}/quote/${quoteId}`;
    } else if (tokenError) {
      return NextResponse.json({ ok: false, error: tokenError.message }, { status: 500 });
    }
  }
  let emailResult: Awaited<ReturnType<typeof sendEmail>>;
  try {
    emailResult = await sendEmail({
      to: toEmail,
      subject: `${isTestSend ? "[TEST] " : ""}${subject}`,
      html: quoteSentEmail({
        customerName: emailCustomerName,
        customerGreeting: emailCustomerName,
        messageBody,
        quote,
        quoteUrl,
        jobTitle: bundle.job.job_title,
        propertyAddress: bundle.job.property_address,
        revised: Number(quote.version_number) > 1,
        businessPhone: bundle.business.phone,
        businessEmail: bundle.business.email
      }),
      text: `${messageBody}\n\nView your quote: ${quoteUrl}${extraAttachments.length ? `\n\nAttached documents: ${extraAttachments.map((item) => item.filename).join(", ")}` : ""}`,
      attachments: extraAttachments,
      jobId: quote.job_id,
      quoteId,
      templateType: isTestSend ? "quote_test" : "quote_sent",
      log: !isTestSend
    });
  } catch (emailError) {
    return NextResponse.json(
      { ok: false, error: `Quote email was not sent. ${emailError instanceof Error ? emailError.message : "The email provider rejected it."}` },
      { status: 502 }
    );
  }

  if (isTestSend) {
    return NextResponse.json({
      ok: true,
      quoteId,
      provider_message_id: emailResult.id,
      pdf_url: artifacts.pdfUrl,
      message: "Test quote email sent. Quote status, job status, customer records, comms, SMS, and nurture were not changed.",
      next_job_status: bundle.job.status,
      next_quote_status: quote.status
    });
  }

  const { data: sentQuote, error: updateError } = await supabase
    .from("quotes")
    .update({
      status: "Sent",
      sent_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      pdf_url: artifacts.pdfUrl ?? quote.pdf_url
    })
    .eq("id", quoteId)
    .select("*")
    .single();

  if (updateError || !sentQuote) {
    return NextResponse.json({ ok: false, error: updateError?.message ?? "Unable to update quote send status." }, { status: 500 });
  }

  await supabase
    .from("jobs")
    .update({
      status: "Quote Sent",
      estimated_value: getQuotePipelineValue(sentQuote) ?? Number(sentQuote.total ?? 0),
      quote_sent_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    .eq("id", quote.job_id);

  if (toEmail !== (bundle.customer.email ?? "")) {
    await supabase.from("customers").update({ email: toEmail }).eq("id", bundle.customer.id);
  }

  await createActivity(supabase, {
    business_id: bundle.business.id,
    job_id: quote.job_id,
    customer_id: bundle.customer.id,
    quote_id: quoteId,
    activity_type: "quote_sent",
    message: `Quote ${quote.quote_ref} sent to ${toEmail}`,
    actor_type: "user",
    actor_id: auth.session.user?.id ?? null,
    actor_name: auth.session.user?.email ?? null,
    linked_entity_type: "quote",
    linked_entity_id: quoteId,
    details: {
      to_email: toEmail,
      subject,
      provider_message_id: emailResult.id ?? null,
      total: Number(sentQuote.total ?? 0)
    }
  });

  // Create/reuse a unified Comms conversation so the customer's reply (via Resend webhook)
  // will thread onto the same conversation in the unified inbox.
  try {
    const conversation = await findOrCreateConversation({
      customerEmail: toEmail,
      channel: "email",
      subject,
      jobId: quote.job_id,
      quoteId
    });

    await supabase.from("messages").insert({
      conversation_id: conversation.id,
      direction: "outbound",
      channel: "email",
      sender_type: "admin",
      sender_name: emailCustomerName,
      sender_email: toEmail,
      body: messageBody,
      subject,
      provider: "resend",
      provider_msg_id: emailResult.id ?? null,
      status: emailResult.status?.toLowerCase().includes("fail") ? "failed" : "sent"
    });

    await supabase
      .from("conversations")
      .update({
        last_message_at: new Date().toISOString(),
        last_message_preview: messageBody.slice(0, 100),
        updated_at: new Date().toISOString()
      })
      .eq("id", conversation.id);
  } catch (convoError) {
    console.warn("Comms conversation/message persist failed for quote send:", convoError instanceof Error ? convoError.message : convoError);
  }

  if (bundle.customer.phone) {
    await sendSMS({
      to: bundle.customer.phone,
      message: SMS_TEMPLATES.quote_sent(bundle.customer.full_name, quote.quote_ref),
      jobId: quote.job_id,
      templateType: "quote_sent"
    }).catch((smsError) => console.warn("Quote SMS failed:", smsError));
  }

  const { data: existingSequence } = await supabase
    .from("nurture_sequences")
    .select("id")
    .eq("quote_id", quoteId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (!existingSequence) {
    await supabase.from("nurture_sequences").insert({
      job_id: quote.job_id,
      quote_id: quoteId,
      status: "active"
    });
  }

  if (body.attachment_document_ids?.length) {
    const existingRows = await supabase
      .from("quote_attachments")
      .select("job_document_id")
      .eq("quote_id", quoteId)
      .in("job_document_id", body.attachment_document_ids);
    const existingIds = new Set(((existingRows.data as Array<{ job_document_id?: string | null }> | null) ?? []).map((row) => row.job_document_id).filter(Boolean));
    const rows = body.attachment_document_ids
      .filter((documentId) => !existingIds.has(documentId))
      .map((documentId) => ({
        quote_id: quoteId,
        job_document_id: documentId,
        attachment_type: "customer_email_attachment"
      }));
    if (rows.length > 0) {
      await supabase.from("quote_attachments").insert(rows);
    }
  }

  return NextResponse.json({
    ok: true,
    quoteId,
    provider_message_id: emailResult.id,
    pdf_url: artifacts.pdfUrl,
    message: `Quote email accepted by ${emailResult.provider === "gmail" ? "Gmail" : "Resend"} and saved.`,
    next_job_status: "Quote Sent",
    next_quote_status: "Sent"
  });
}

function getAppUrl() {
  const fallback = "https://we-are-roofing-one.vercel.app";
  const raw = (process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || fallback).replace(/\/$/, "");
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host === "weareroofing.co.uk" ? fallback : url;
  } catch {
    return fallback;
  }
}

async function buildDocumentAttachments(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  jobId: string,
  documentIds: string[]
) {
  const uniqueIds = [...new Set(documentIds)].filter(Boolean);
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase
    .from("job_documents")
    .select("*")
    .eq("job_id", jobId)
    .in("id", uniqueIds);

  if (error) {
    throw new Error(error.message);
  }

  const documents = ((data as JobDocumentRecord[] | null) ?? []).filter((document) => document.storage_bucket && document.storage_path && !document.mime_type?.includes("text/html"));
  const attachments: Array<{ filename: string; content: string; contentType?: string }> = [];
  let totalBytes = 0;

  for (const document of documents) {
    const fileSize = Number(document.file_size ?? 0);
    totalBytes += fileSize;
    if (fileSize > 25 * 1024 * 1024 || totalBytes > 25 * 1024 * 1024) {
      throw new Error("Selected documents exceed the 25 MB email attachment allowance. Please deselect a file or send fewer attachments.");
    }

    const download = await supabase.storage.from(document.storage_bucket as string).download(document.storage_path as string);
    if (download.error || !download.data) {
      throw new Error(download.error?.message ?? `Could not attach ${document.display_name}.`);
    }

    const buffer = Buffer.from(await download.data.arrayBuffer());
    attachments.push({
      filename: document.display_name || document.storage_path?.split("/").at(-1) || "document",
      content: buffer.toString("base64"),
      contentType: document.mime_type ?? "application/octet-stream"
    });
  }

  return attachments;
}

async function linkExistingRoofPlanDocument(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  jobId: string,
  quoteId: string,
  documentId: string
) {
  const { data: document, error } = await supabase
    .from("job_documents")
    .select("id, job_id, storage_bucket, storage_path, display_name, mime_type, document_type")
    .eq("id", documentId)
    .eq("job_id", jobId)
    .single();

  if (error || !document) {
    throw new Error(error?.message ?? "The selected roof plan document could not be found on this job.");
  }

  if (!document.storage_bucket || !document.storage_path) {
    throw new Error("The selected roof plan document is not stored correctly yet.");
  }

  await supabase.from("quote_attachments").delete().eq("quote_id", quoteId).eq("attachment_type", "inline_quote_roof_plan");

  const insertResult = await supabase.from("quote_attachments").insert({
    quote_id: quoteId,
    job_document_id: documentId,
    attachment_type: "inline_quote_roof_plan"
  });
  if (insertResult.error) throw new Error(insertResult.error.message);

  return { documentId };
}

async function validateRoofPlanDocument(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  jobId: string,
  documentId: string
) {
  const { data: document, error } = await supabase
    .from("job_documents")
    .select("id, storage_bucket, storage_path")
    .eq("id", documentId)
    .eq("job_id", jobId)
    .single();

  if (error || !document) {
    throw new Error(error?.message ?? "The selected roof plan document could not be found on this job.");
  }

  if (!document.storage_bucket || !document.storage_path) {
    throw new Error("The selected roof plan document is not stored correctly yet.");
  }

  return { documentId };
}
