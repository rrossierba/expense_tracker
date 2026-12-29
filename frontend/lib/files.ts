import { api } from "./api-client";

export const XLSX_MEDIA_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Largest file that the backend accepts. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/**
 * `text` as part of a file name: lowercase letters and digits joined by
 * hyphens, or `fallback` if it has none.
 */
export function fileNamePart(text: string, fallback: string): string {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return plain.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join("-") || fallback;
}

/** Get a file from the backend and save it as `name`. */
export async function downloadFile(endpoint: string, name: string): Promise<void> {
  const url = URL.createObjectURL(await api.download(endpoint));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Not at once: the browser reads the file after the click
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
