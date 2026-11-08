export function knowledgePrivateUploadsEnabled() {
  return process.env.KNOWLEDGE_PRIVATE_UPLOADS_ENABLED === "true";
}

export function knowledgeFileUrl(requestUrl: string, storagePath: string) {
  const url = new URL("/api/admin/knowledge/file", requestUrl);
  url.searchParams.set("path", storagePath);
  return url.toString();
}

export function isKnowledgeFilePath(storagePath: string) {
  return /^knowledge\/(?:uploads\/)?[0-9]+-[a-zA-Z0-9._-]+$/.test(storagePath);
}
