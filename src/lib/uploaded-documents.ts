import {HttpError} from "./errors";
import {PROOF_TYPES, sniff} from "./private-files";

/** Contracts and invoices that staff prepare outside the system and upload (PDF or image, stored encrypted). */
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Checks an uploaded form file by size and content, and returns what is stored. */
export async function readUploadedDocument(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || !file.size) throw new HttpError(400, "FILE_REQUIRED", "Choose a file to upload.");
  if (file.size > DOCUMENT_MAX_BYTES) throw new HttpError(400, "FILE_TOO_LARGE", "The file must not exceed 10 MB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!sniff(bytes, file.type)) throw new HttpError(415, "BAD_FILE_TYPE", "Upload a PDF, PNG, JPG or WebP file.");
  return {bytes, ext: PROOF_TYPES[file.type].ext, fileName: documentFileName(file.name, file.type)};
}

/** File name for the download: the uploaded name without path or control characters, always with the real extension. */
export function documentFileName(original: string, mime: string) {
  const base = original.replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[\u0000-\u001f\u007f"<>:|?*]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return (base || "document") + "." + PROOF_TYPES[mime].ext;
}

const MIME: Record<string, string> = Object.fromEntries(Object.entries(PROOF_TYPES).map(([mime, t]) => [t.ext, mime]));
/** Response headers of a private document download. */
export function documentHeaders(fileName: string, fileKey: string) {
  const ascii = fileName.replace(/[^\x20-\x7e]+/g, "_").replace(/["\\]/g, "_");
  return {"Content-Type": MIME[fileKey.split(".").pop()!] || "application/octet-stream",
    "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`,
    "Cache-Control": "private,no-store", "X-Content-Type-Options": "nosniff"};
}
