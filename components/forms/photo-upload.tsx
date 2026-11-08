"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PHOTO_TYPES } from "@/lib/constants";

type Props = {
  jobId: string;
};

export function PhotoUploadButton({ jobId }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [photoType, setPhotoType] = useState<(typeof PHOTO_TYPES)[number]>("General");
  const [caption, setCaption] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const [isPending, startTransition] = useTransition();

  async function uploadFiles(files: File[]) {
    if (!files.length || uploading) return;
    setMessage(null);
    setError(null);
    setUploading(true);

    const failed: File[] = [];
    let uploaded = 0;
    try {
      for (const file of files) {
        try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("photo_type", photoType);
        if (caption.trim()) {
          formData.append("caption", caption.trim());
        }

        const response = await fetch(`/api/jobs/${jobId}/photos`, {
          method: "POST",
          body: formData
        });

        const result = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!response.ok || !result?.ok) {
          throw new Error(result?.error || `Upload failed for ${file.name}`);
        }
        uploaded += 1;
        } catch {
          failed.push(file);
        }
      }

      setFailedFiles((current) => [...current.filter((file) => !files.includes(file)), ...failed]);
      if (!failed.length && failedFiles.every((file) => files.includes(file))) setCaption("");
      if (uploaded) { setMessage(`${uploaded} photo${uploaded === 1 ? "" : "s"} uploaded.`); startTransition(() => router.refresh()); }
      if (failed.length) setError(`${failed.length} photo${failed.length === 1 ? "" : "s"} failed: ${failed.map((file) => file.name).join(", ")}. Retry only these files.`);
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--border)] p-4">
      <div className="grid gap-3 md:grid-cols-[minmax(0,180px)_1fr_auto]">
        <select
          aria-label="Photo type"
          className="field"
          disabled={isPending || uploading}
          onChange={(event) => setPhotoType(event.target.value as (typeof PHOTO_TYPES)[number])}
          value={photoType}
        >
          {PHOTO_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <input
          aria-label="Photo caption"
          className="field"
          disabled={isPending || uploading}
          onChange={(event) => setCaption(event.target.value)}
          placeholder="Optional caption for this upload batch"
          value={caption}
        />
        <label className="button-secondary cursor-pointer text-center">
          {uploading || isPending ? "Uploading..." : "Upload Photos"}
          <input
            ref={inputRef}
            accept="image/*"
            className="sr-only"
            multiple
            onChange={(event) => {
              void uploadFiles(Array.from(event.target.files ?? []));
            }}
            type="file"
          />
        </label>
      </div>
      {message ? <p className="text-sm text-[#7ce3a6]">{message}</p> : null}
      {error ? <p className="text-sm text-[#ff9a91]">{error}</p> : null}
      {failedFiles.length ? <button className="button-ghost" disabled={uploading || isPending} onClick={() => void uploadFiles(failedFiles)} type="button">Retry failed photos</button> : null}
    </div>
  );
}
