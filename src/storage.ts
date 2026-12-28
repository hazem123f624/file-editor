import type { JSONContent } from "@tiptap/core";
import { DEFAULT_SETTINGS, type Settings } from "./types";

export interface SavedCv {
  name: string;
  settings: Settings;
  content: JSONContent;
}

const KEY = "cv-editor:current";

export function loadCv(): SavedCv | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const cv = JSON.parse(raw) as SavedCv;
    return cv.content ? { ...cv, settings: { ...DEFAULT_SETTINGS, ...cv.settings } } : null;
  } catch {
    return null;
  }
}

/** False when the browser refuses, e.g. storage is full. */
export function storeCv(cv: SavedCv): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(cv));
    return true;
  } catch {
    return false;
  }
}

export function download(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
