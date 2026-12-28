import type { JSONContent } from "@tiptap/core";
import {
  AlignmentType,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  Paragraph,
  type ParagraphChild,
  Tab,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IRunOptions,
} from "docx";
import { PAPER_MM, SINGLE_LINE, type Settings } from "../types";

const twip = (mm: number) => Math.round((mm / 25.4) * 1440);
const hex = (colour: string) => {
  const rgb = colour.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)/);
  if (rgb) return rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
  return /^#[0-9a-f]{6}$/i.test(colour) ? colour.slice(1) : undefined;
};

const ALIGN = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
} as const;

function textRun(node: JSONContent, rtl: boolean, tab: boolean): ParagraphChild {
  const o: Record<string, unknown> = { rightToLeft: rtl || undefined };
  let href: string | undefined;
  for (const mark of node.marks ?? []) {
    const a = mark.attrs ?? {};
    if (mark.type === "bold") o.bold = o.boldComplexScript = true;
    if (mark.type === "italic") o.italics = o.italicsComplexScript = true;
    if (mark.type === "underline") o.underline = {};
    if (mark.type === "strike") o.strike = true;
    if (mark.type === "subscript") o.subScript = true;
    if (mark.type === "superscript") o.superScript = true;
    if (mark.type === "highlight") o.shading = { fill: hex(a.color ?? "#ffff00") ?? "ffff00" };
    if (mark.type === "link") href = a.href;
    if (mark.type === "textStyle") {
      if (a.color) o.color = hex(a.color);
      if (a.fontFamily) o.font = String(a.fontFamily).split(",")[0].replace(/['"]/g, "");
      if (a.fontSize) o.size = o.sizeComplexScript = Math.round(parseFloat(a.fontSize) * 2);
    }
  }
  const options = { ...o, children: tab ? [new Tab(), node.text ?? ""] : [node.text ?? ""] } as IRunOptions;
  if (!href) return new TextRun(options);
  return new ExternalHyperlink({ link: href, children: [new TextRun({ ...options, style: "Hyperlink" })] });
}

function picture(node: JSONContent, sizes: Map<string, { w: number; h: number }>): Paragraph | null {
  const { src, width, align } = node.attrs ?? {};
  const match = /^data:image\/(png|jpe?g|gif|bmp);base64,(.+)$/.exec(src ?? "");
  if (!match) return null;
  const natural = sizes.get(src) ?? { w: 1, h: 1 };
  const w = Number(width) || 120;
  return new Paragraph({
    alignment: ALIGN[(align as keyof typeof ALIGN) ?? "left"],
    children: [
      new ImageRun({
        type: match[1].startsWith("jp") ? "jpg" : (match[1] as "png" | "gif" | "bmp"),
        data: Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0)),
        transformation: { width: w, height: Math.round((w * natural.h) / natural.w) },
      }),
    ],
  });
}

interface Context {
  textWidth: number; // twips
  sizes: Map<string, { w: number; h: number }>;
  lists: number;
}

function paragraph(node: JSONContent, extra: Record<string, unknown> = {}): Paragraph {
  const a = node.attrs ?? {};
  const rtl = a.dir === "rtl";
  let tabbed = false;
  const children = (node.content ?? []).flatMap((c): ParagraphChild[] => {
    if (c.type === "hardBreak") return [new TextRun({ break: 1 })];
    if (c.type !== "text") return [];
    const side = !!c.marks?.some((m) => m.type === "rightSide");
    const first = side && !tabbed;
    tabbed ||= side;
    return [textRun(c, rtl, first)];
  });
  let align = a.textAlign as keyof typeof ALIGN | undefined;
  // In a right-to-left paragraph Word treats "left" and "right" as start and end.
  if (rtl && align === "right") align = "left";
  else if (rtl && align === "left") align = "right";
  const spacing: Record<string, number> = {};
  if (a.spaceBefore != null) spacing.before = a.spaceBefore * 20;
  if (a.spaceAfter != null) spacing.after = a.spaceAfter * 20;
  if (a.lineHeight) spacing.line = Math.round((parseFloat(a.lineHeight) / SINGLE_LINE) * 240);

  return new Paragraph({
    children,
    bidirectional: rtl || undefined,
    alignment: align ? ALIGN[align] : undefined,
    spacing: Object.keys(spacing).length ? spacing : undefined,
    indent: a.indent ? { start: a.indent * 360 } : undefined,
    heading:
      node.type === "heading"
        ? [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][a.level - 1]
        : undefined,
    tabStops: tabbed ? [{ type: "right", position: extra.width as number }] : undefined,
    ...extra,
  });
}

function blocks(nodes: JSONContent[], ctx: Context, width: number, depth = 0): (Paragraph | Table)[] {
  return nodes.flatMap((node): (Paragraph | Table)[] => {
    switch (node.type) {
      case "paragraph":
      case "heading":
        return [paragraph(node, { width })];
      case "bulletList":
      case "orderedList": {
        const ordered = node.type === "orderedList";
        const instance = ctx.lists++;
        return (node.content ?? []).flatMap((item) =>
          (item.content ?? []).flatMap((child, i) => {
            if (child.type !== "paragraph") return blocks([child], ctx, width, depth + 1);
            const marker =
              i === 0
                ? { numbering: { reference: ordered ? "numbers" : "bullets", level: Math.min(depth, 4), instance } }
                : { indent: { start: 360 * (depth + 1) } };
            return [paragraph(child, { width, ...marker })];
          }),
        );
      }
      case "horizontalRule":
        return [new Paragraph({ border: { bottom: { style: "single", size: 6, color: "999999" } } })];
      case "pageBreak":
        return [new Paragraph({ children: [new PageBreak()] })];
      case "image": {
        const p = picture(node, ctx.sizes);
        return p ? [p] : [];
      }
      case "table": {
        const columns = Math.max(
          1,
          ...(node.content ?? []).map((r) =>
            (r.content ?? []).reduce((n, c) => n + (c.attrs?.colspan ?? 1), 0),
          ),
        );
        const cell = Math.floor(width / columns);
        return [
          new Table({
            width: { size: width, type: WidthType.DXA },
            columnWidths: Array(columns).fill(cell),
            rows: (node.content ?? []).map(
              (row) =>
                new TableRow({
                  children: (row.content ?? []).map(
                    (c) =>
                      new TableCell({
                        columnSpan: c.attrs?.colspan,
                        rowSpan: c.attrs?.rowspan,
                        width: { size: cell * (c.attrs?.colspan ?? 1), type: WidthType.DXA },
                        margins: { left: 100, right: 100 },
                        children: blocks(c.content ?? [], ctx, cell - 200),
                      }),
                  ),
                }),
            ),
          }),
        ];
      }
      default:
        return [];
    }
  });
}

export function buildDocx(
  content: JSONContent,
  settings: Settings,
  sizes = new Map<string, { w: number; h: number }>(),
): Document {
  const paper = PAPER_MM[settings.paper];
  const m = settings.margins;
  const textWidth = twip(paper.w - m.left - m.right);
  const size = Math.round(settings.size * 2);
  const accent = hex(settings.accent) ?? "1f4e79";
  const heading = (scale: number, before: number, after: number) => ({
    run: {
      font: settings.font,
      size: Math.round(size * scale),
      sizeComplexScript: Math.round(size * scale),
      bold: true,
      color: accent,
    },
    paragraph: { spacing: { before: before * 20, after: after * 20 } },
  });
  const levels = (ordered: boolean) =>
    [0, 1, 2, 3, 4].map((level) => ({
      level,
      format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
      text: ordered ? `%${level + 1}.` : level % 2 ? "◦" : "•",
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 270 } } },
    }));

  return new Document({
    styles: {
      default: {
        document: {
          run: { font: settings.font, size, sizeComplexScript: size },
          paragraph: { spacing: { after: 80, line: 240 } },
        },
        heading1: heading(2, 0, 4),
        heading2: {
          ...heading(1.18, 10, 4),
          paragraph: {
            spacing: { before: 200, after: 80 },
            border: { bottom: { style: "single" as const, size: 6, color: accent } },
          },
        },
        heading3: heading(1.05, 6, 2),
      },
    },
    numbering: {
      config: [
        { reference: "bullets", levels: levels(false) },
        { reference: "numbers", levels: levels(true) },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: twip(paper.w), height: twip(paper.h) },
            margin: { top: twip(m.top), right: twip(m.right), bottom: twip(m.bottom), left: twip(m.left) },
          },
        },
        children: blocks(content.content ?? [], { textWidth, sizes, lists: 1 }, textWidth),
      },
    ],
  });
}

/** Pictures need their shape worked out before Word can place them. */
async function imageSizes(content: JSONContent) {
  const sources: string[] = [];
  const walk = (n: JSONContent) => {
    if (n.type === "image" && n.attrs?.src) sources.push(n.attrs.src);
    n.content?.forEach(walk);
  };
  walk(content);
  const sizes = new Map<string, { w: number; h: number }>();
  await Promise.all(
    sources.map(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode().catch(() => {});
      if (img.naturalWidth) sizes.set(src, { w: img.naturalWidth, h: img.naturalHeight });
    }),
  );
  return sizes;
}

export async function exportDocx(content: JSONContent, settings: Settings): Promise<Blob> {
  return Packer.toBlob(buildDocx(content, settings, await imageSizes(content)));
}
