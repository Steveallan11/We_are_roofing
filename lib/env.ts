import { z } from "zod";

const clientSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  NEXT_PUBLIC_MVP_ADMIN_EMAIL: z.string().email().optional()
});

const serverSchema = clientSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENCODE_API_KEY: z.string().min(1).optional(),
  OPENCODE_MODEL: z.string().min(1).optional(),
  EXA_API_KEY: z.string().min(1).optional(),
  OPENAI_RECEIPT_MODEL: z.string().min(1).optional(),
  OPENAI_SURVEY_VISION_MODEL: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_FROM_EMAIL: z.string().email().optional(),
  RESEND_FROM_NAME: z.string().min(1).optional(),
  RESEND_REPLY_TO_EMAIL: z.string().email().optional(),
  RESEND_BCC_EMAIL: z.string().email().optional(),
  EMAIL_PROVIDER: z.enum(["resend", "gmail"]).optional(),
  GMAIL_SMTP_USER: z.string().email().optional(),
  GMAIL_SMTP_APP_PASSWORD: z.string().min(1).optional(),
  NOTION_API_KEY: z.string().min(1).optional(),
  NOTION_QUOTES_DATA_SOURCE_ID: z.string().min(1).optional(),
  NOTION_KNOWLEDGE_DATA_SOURCE_ID: z.string().min(1).optional(),
  NOTION_VERSION: z.string().min(1).default("2025-09-03"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  MVP_ADMIN_EMAIL: z.string().email().optional(),
  TWILIO_ACCOUNT_SID: z.string().min(1).optional(),
  TWILIO_AUTH_TOKEN: z.string().min(1).optional(),
  TWILIO_FROM_NUMBER: z.string().min(1).optional()
});

export const clientEnv = clientSchema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_MVP_ADMIN_EMAIL: process.env.NEXT_PUBLIC_MVP_ADMIN_EMAIL
});

export const serverEnv = serverSchema.safeParse(process.env);

export function requireClientEnv() {
  if (!clientEnv.success) {
    throw new Error(`Missing client env: ${clientEnv.error.message}`);
  }
  return clientEnv.data;
}

export function requireServerEnv() {
  if (!serverEnv.success) {
    throw new Error(`Missing server env: ${serverEnv.error.message}`);
  }
  return serverEnv.data;
}
