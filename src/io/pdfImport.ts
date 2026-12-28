import type { JSONContent } from "@tiptap/core";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { DEFAULT_SETTINGS, FONTS, type Settings } from "../types";
import { bodySize, pdfToDoc, type PdfPage, type PdfText } from "./pdfLayout";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const MM_PER_PT = 25.4 / 72;

function familyOf(raw: string): string | null {
  const name = raw.replace(/^[A-Z]{6}\+/, "").toLowerCase().replace(/[^a-z]/g, "");
  const alias: Record<string, string> = {
    carlito: "Calibri",
    caladea: "Cambria",
    liberationsans: "Arial",
    liberationserif: "Times New Roman",
    tinos: "Times New Roman",
    arimo: "Arial",
    timesroman: "Times New Roman",
  };
  for (const [key, family] of Object.entries(alias)) if (name.startsWith(key)) return family;
  return FONTS.find((f) => name.startsWith(f.toLowerCase().replace(/\s/g, ""))) ?? null;
}

export async function importPdf(data: ArrayBuffer): Promise<{ content: JSONContent; settings: Settings }> {
  // pdf.js takes ownership of the buffer it is given, so hand it a copy.
  // The extra properties include each font's real name, which says if it is bold.
  const task = pdfjs.getDocument({ data: data.slice(0), fontExtraProperties: true });
  const pdf = await task.promise;
  const pages: PdfPage[] = [];
  const families = new Map<string, number>();

  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const view = page.getViewport({ scale: 1 });
      await page.getOperatorList(); // loads the real font names
      const text = await page.getTextContent();
      const links = (await page.getAnnotations()).filter((a) => a.subtype === "Link" && a.url);

      const names = new Map<string, string>();
      const items: PdfText[] = [];
      for (const item of text.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        let font = names.get(item.fontName);
        if (font === undefined) {
          font = page.commonObjs.has(item.fontName) ? (page.commonObjs.get(item.fontName)?.name ?? "") : "";
          names.set(item.fontName, font!);
        }
        const [a, b, c, d, e, f] = pdfjs.Util.transform(view.transform, item.transform);
        const size = Math.hypot(c, d) || Math.hypot(a, b);
        const link = links.find((l) => {
          const [x1, y1] = view.convertToViewportPoint(l.rect[0], l.rect[1]);
          const [x2, y2] = view.convertToViewportPoint(l.rect[2], l.rect[3]);
          const mid = e + item.width / 2;
          return (
            mid >= Math.min(x1, x2) && mid <= Math.max(x1, x2) &&
            f - size / 3 >= Math.min(y1, y2) && f - size / 3 <= Math.max(y1, y2)
          );
        });
        const family = familyOf(font!);
        if (family) families.set(family, (families.get(family) ?? 0) + item.str.length);
        items.push({
          // Arabic is often stored as joined letter shapes; turn them back into plain letters.
          text: item.str.replace(/[\ufb00-\ufdff\ufe70-\ufefc]+/g, (s) => s.normalize("NFKC")),
          x: e,
          y: f,
          width: item.width,
          size,
          font: font!,
          bold: /bold|black|heavy|semib/i.test(font!),
          italic: /italic|oblique/i.test(font!),
          href: link?.url,
        });
      }
      pages.push({ width: view.width, height: view.height, items });
    }
  } finally {
    await task.destroy();
  }

  const all = pages.flatMap((p) => p.items);
  if (!all.length) {
    throw new Error("This PDF is a scanned picture, so it has no text to edit. Open a PDF that was saved from Word or a CV site.");
  }

  // Some fonts report the Arabic "yeh" as its Persian twin.
  if (!all.some((i) => /[پچژگ]/.test(i.text))) for (const i of all) i.text = i.text.replaceAll("ی", "ي");

  const margin = (mm: number) => Math.round(Math.min(30, Math.max(8, mm * MM_PER_PT)));
  const first = pages[0];
  const left = Math.min(...first.items.map((i) => i.x));
  const right = first.width - Math.max(...first.items.map((i) => i.x + i.width));
  const top = Math.min(...first.items.map((i) => i.y - i.size));

  return {
    content: pdfToDoc(pages),
    settings: {
      ...DEFAULT_SETTINGS,
      paper: Math.abs(first.width - 612) < 4 ? "letter" : "a4",
      margins: { left: margin(left), right: margin(right), top: margin(top), bottom: margin(Math.min(top, left)) },
      font: [...families].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Arial",
      size: bodySize(all),
    },
  };
}

/** Draws the pages of the original PDF, to compare against while editing. */
export async function renderPdf(data: ArrayBuffer, into: HTMLElement, width: number) {
  const task = pdfjs.getDocument({ data: data.slice(0) });
  const pdf = await task.promise;
  const sheets: HTMLCanvasElement[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const scale = (width / page.getViewport({ scale: 1 }).width) * (window.devicePixelRatio || 1);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = `${width}px`;
    await page.render({ canvas, viewport }).promise;
    sheets.push(canvas);
  }
  await task.destroy();
  into.replaceChildren(...sheets);
}
