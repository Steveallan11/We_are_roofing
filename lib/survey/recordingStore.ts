"use client";

const DB_NAME = "we-are-roofing-video-v1";
const STORE_NAME = "recordings";

export type SavedRecording = {
  id: string;
  jobId: string;
  label: string;
  name: string;
  type: string;
  updatedAt: number;
  blob: Blob;
  chunks?: Blob[];
};

export async function appendRecordingChunk(recordingId: string, jobId: string, chunk: Blob, label = "Survey recording") {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(recordingId);
    request.onsuccess = () => {
      const current = request.result as SavedRecording | undefined;
      store.put({
        id: recordingId, jobId, label, name: current?.name || `survey-${Date.now()}.webm`,
        type: chunk.type || current?.type || "video/webm", updatedAt: Date.now(),
        blob: new Blob(), chunks: [...(current?.chunks || []), chunk]
      } satisfies SavedRecording);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not save recording segment."));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not save recording segment."));
    tx.onabort = () => reject(tx.error ?? new Error("Could not save recording segment."));
  });
  db.close();
}

export async function finalizeRecording(recordingId: string, file: File, jobId: string, label: string) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put({
      id: recordingId, jobId, label, name: file.name, type: file.type, updatedAt: Date.now(), blob: file
    } satisfies SavedRecording);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("Could not finalize recording."));
  });
  db.close();
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Local recording storage is unavailable."));
  });
}

export async function saveRecording(recording: SavedRecording) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(recording);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("Could not save recording on this device."));
  });
  db.close();
}

export async function getSavedRecordings(jobId: string): Promise<SavedRecording[]> {
  const db = await openDb();
  const rows = await new Promise<SavedRecording[]>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve((request.result as SavedRecording[]).filter((item) => item.jobId === jobId).map((item) => ({
      ...item,
      blob: item.chunks?.length ? new Blob(item.chunks, { type: item.type || "video/webm" }) : item.blob
    })));
    request.onerror = () => reject(request.error ?? new Error("Could not read saved recordings."));
  });
  db.close();
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteSavedRecording(id: string) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("Could not remove local recording."));
  });
  db.close();
}
