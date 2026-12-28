/** Turns the loose pieces of text on a PDF page back into headings, paragraphs and lists. */
import type { JSONContent } from "@tiptap/core";

export interface PdfText {
  text: string;
  x: number; // points from the left
  y: number; // baseline, points from the top
  width: number;
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
  href?: string;
}

export interface PdfPage {
  width: number;
  height: number;
  items: PdfText[];
}

interface Segment {
  items: PdfText[];
  x: number;
  end: number;
}

interface Line {
  segments: Segment[];
  y: number;
  x: number;
  end: number;
  size: number;
}

const BULLET = /^\s*([•▪◦‣●■◆➤►·∙\uf0b7\uf0a7]|[-–—*](?=\s))\s*/;
const NUMBER = /^\s*(\d{1,2}[.)])\s+/;
const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/;

const segmentText = (s: Segment) => s.items.map((i) => i.text).join("");
const lineText = (l: Line) => l.segments.map(segmentText).join(" ");

function toLines(items: PdfText[]): Line[] {
  const rows: PdfText[][] = [];
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - item.y) <= Math.max(row[0].size, item.size) * 0.45) row.push(item);
    else rows.push([item]);
  }

  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const segments: Segment[] = [];
    for (const item of row) {
      const seg = segments[segments.length - 1];
      const gap = seg ? item.x - seg.end : 0;
      if (seg && gap < item.size * 1.8) {
        const before = seg.items[seg.items.length - 1];
        if (gap > item.size * 0.12 && !/\s$/.test(before.text) && !/^\s/.test(item.text)) {
          seg.items.push({ ...item, text: " " + item.text });
        } else seg.items.push(item);
        seg.end = Math.max(seg.end, item.x + item.width);
      } else segments.push({ items: [item], x: item.x, end: item.x + item.width });
    }
    // Right-to-left scripts read from the far side of the line.
    if (row.some((i) => RTL.test(i.text))) {
      segments.reverse();
      for (const s of segments) s.items = reorderRtl(s.items);
    }
    return {
      segments,
      y: row[0].y,
      x: row[0].x,
      end: Math.max(...segments.map((s) => s.end)),
      size: Math.max(...row.map((i) => i.size)),
    };
  });
}

const MIRRORED: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[" };

/** Puts pieces that were placed right-to-left back into reading order. */
function reorderRtl(items: PdfText[]): PdfText[] {
  const ordered: PdfText[] = [];
  let ltr = 0; // how many left-to-right pieces sit at the end of the list
  for (const item of [...items].reverse()) {
    const text = item.text.trim();
    const piece = { ...item, text: MIRRORED[text] ?? text };
    // Latin words and numbers keep their own left-to-right order.
    const latin = !RTL.test(text) && /[A-Za-z0-9]/.test(text);
    if (latin) ordered.splice(ordered.length - ltr, 0, piece);
    else ordered.push(piece);
    ltr = latin ? ltr + 1 : 0;
  }
  return ordered.map((piece, n) => {
    const before = ordered[n - 1];
    if (!before) return piece;
    // Letters of one word touch; words have a gap between them.
    const gap = Math.max(before.x - (piece.x + piece.width), piece.x - (before.x + before.width));
    return gap > piece.size * 0.12 ? { ...piece, text: " " + piece.text } : piece;
  });
}

/** Where a sidebar CV splits into two columns, or null for a single column. */
export function findGutter(page: PdfPage): number | null {
  const lines = toLines(page.items);
  const segments = lines.flatMap((l) => l.segments);
  if (segments.length < 16) return null;
  for (let x = page.width * 0.22; x <= page.width * 0.72; x += 4) {
    const left = segments.filter((s) => s.end <= x);
    const rightSide = segments.filter((s) => s.x >= x);
    const crossing = segments.length - left.length - rightSide.length;
    if (left.length < 7 || rightSide.length < 7 || crossing > segments.length * 0.12) continue;
    // A real column has a shared left edge; right-aligned dates do not.
    const edges = rightSide.map((s) => s.x);
    const aligned = Math.max(...edges.map((e) => edges.filter((o) => Math.abs(o - e) < 4).length));
    const widths = rightSide.filter((s) => s.end - s.x > page.width * 0.18).length;
    if (aligned >= rightSide.length * 0.5 && widths >= 4) return x;
  }
  return null;
}

/** Splits a page into the blocks of text that should be read one after another. */
function regions(page: PdfPage): PdfText[][] {
  const gutter = findGutter(page);
  if (gutter === null) return [page.items];
  const spanning = page.items.filter((i) => i.x < gutter && i.x + i.width > gutter);
  const firstColumnY = Math.min(
    ...page.items.filter((i) => i.x >= gutter).map((i) => i.y),
  );
  const header = page.items.filter(
    (i) => i.y < firstColumnY - 2 || spanning.some((s) => Math.abs(s.y - i.y) < 2 && s.y < page.height * 0.2),
  );
  const rest = page.items.filter((i) => !header.includes(i));
  return [header, rest.filter((i) => i.x < gutter), rest.filter((i) => i.x >= gutter)].filter((r) => r.length);
}

export function bodySize(items: PdfText[]): number {
  const count = new Map<number, number>();
  for (const i of items) {
    const size = Math.round(i.size * 2) / 2;
    count.set(size, (count.get(size) ?? 0) + i.text.length);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
}

function runs(items: PdfText[], body: number, extra: { type: string }[] = []): JSONContent[] {
  const out: JSONContent[] = [];
  for (const item of items) {
    if (!item.text) continue;
    const marks: NonNullable<JSONContent["marks"]> = [...extra];
    if (item.bold) marks.push({ type: "bold" });
    if (item.italic) marks.push({ type: "italic" });
    if (item.href) marks.push({ type: "link", attrs: { href: item.href } });
    const size = Math.round(item.size * 2) / 2;
    const attrs: Record<string, string> = {};
    if (size !== body) attrs.fontSize = `${size}pt`;
    if (Object.keys(attrs).length) marks.push({ type: "textStyle", attrs });
    const prev = out[out.length - 1];
    if (prev && JSON.stringify(prev.marks ?? []) === JSON.stringify(marks)) prev.text += item.text;
    else out.push({ type: "text", text: item.text, ...(marks.length ? { marks } : {}) });
  }
  return out;
}

/** Removes the typed bullet or number from the front of a line's text. */
function stripMarker(items: PdfText[], marker: RegExp): PdfText[] {
  let left = items.map((i) => i.text).join("").match(marker)![0].length;
  return items.flatMap((i) => {
    const cut = Math.min(left, i.text.length);
    left -= cut;
    const text = i.text.slice(cut);
    return text ? [{ ...i, text }] : [];
  });
}

interface Block {
  kind: "p" | "h" | "bullet" | "number";
  level: number;
  items: PdfText[];
  side: PdfText[];
  last: Line;
  textX: number;
  align: "left" | "center" | "right";
  spaceBefore: number;
}

function blocksOf(items: PdfText[], body: number): Block[] {
  const lines = toLines(items);
  if (!lines.length) return [];
  const minX = Math.min(...lines.map((l) => l.x));
  const maxEnd = Math.max(...lines.map((l) => l.end));
  const width = maxEnd - minX;
  const blocks: Block[] = [];

  for (const line of lines) {
    const prev = blocks[blocks.length - 1];
    const text = lineText(line).trim();
    if (!text) continue;

    const main = [...line.segments];
    let side: PdfText[] = [];
    const tail = main[main.length - 1];
    const rtl = RTL.test(lineText(line));
    const atFarEdge = rtl ? tail.x - minX < width * 0.06 : maxEnd - tail.end < width * 0.06;
    if (main.length > 1 && atFarEdge) {
      main.pop();
      side = tail.items;
    }
    let content = main.flatMap((s, n) =>
      n ? s.items.map((i, m) => (m ? i : { ...i, text: "  " + i.text })) : s.items,
    );

    const all = content.map((i) => i.text).join("");
    const kind = BULLET.test(all) ? "bullet" : NUMBER.test(all) ? "number" : "p";
    const gap = prev ? line.y - prev.last.y : 0;
    const pitch = line.size * 1.65;

    // A wrapped line continues the block above it.
    if (
      prev &&
      kind === "p" &&
      !side.length &&
      prev.kind !== "h" &&
      gap > 0 &&
      gap <= pitch &&
      Math.abs(line.size - prev.last.size) < 0.6 &&
      (prev.kind === "p"
        ? !prev.side.length &&
          (rtl
            ? prev.last.x < maxEnd - width * 0.82 && Math.abs(line.end - prev.last.end) < line.size * 1.5
            : prev.last.end > minX + width * 0.82 && Math.abs(line.x - prev.textX) < line.size * 1.5)
        : rtl || line.x >= prev.textX - 2)
    ) {
      const space = /[\s-]$/.test(prev.items[prev.items.length - 1].text) ? "" : " ";
      prev.items.push({ ...content[0], text: space + content[0].text }, ...content.slice(1));
      prev.last = line;
      continue;
    }

    let level = 0;
    if (kind === "p" && text.length < 70) {
      const caps = text === text.toUpperCase() && /\p{Lu}{3}/u.test(text) && !side.length;
      if (line.size >= body * 1.55) level = 1;
      else if (line.size >= body * 1.12 || (caps && text.length < 45)) level = 2;
    }

    let textX = line.x;
    if (kind !== "p") {
      content = stripMarker(content, kind === "bullet" ? BULLET : NUMBER);
      textX = content.length ? content[0].x : line.x;
      // The bullet is often its own piece of text, so fall back to an estimate.
      if (textX <= line.x) textX = line.x + line.size * 0.8;
    }

    const lead = line.x - minX;
    const trail = maxEnd - line.end;
    let align: Block["align"] = "left";
    if (kind === "p" && !side.length && lead > width * 0.08) {
      if (Math.abs(lead - trail) < width * 0.05) align = "center";
      else if (trail < width * 0.02 && lead > width * 0.4) align = "right";
    }

    const extra = prev ? gap - line.size * 1.3 : 0;
    blocks.push({
      kind: level ? "h" : kind,
      level,
      items: content,
      side,
      last: line,
      textX,
      align,
      spaceBefore: extra > 2 ? Math.min(Math.round(extra), 24) : 0,
    });
  }
  return blocks;
}

function paragraph(b: Block, body: number): JSONContent {
  const all = [...b.items, ...b.side];
  const rtl = RTL.test(all.map((i) => i.text).join(""));
  const attrs: Record<string, unknown> = { spaceBefore: b.spaceBefore, spaceAfter: 0 };
  if (b.align !== "left") attrs.textAlign = b.align;
  if (rtl) attrs.dir = "rtl";
  // Headings are bold by their style, so they need no bold of their own.
  const plain = (list: PdfText[]) => (b.kind === "h" ? list.map((i) => ({ ...i, bold: false })) : list);
  const content = [...runs(plain(b.items), body), ...runs(plain(b.side), body, [{ type: "rightSide" }])];
  if (b.kind === "h") {
    return { type: "heading", attrs: { ...attrs, level: b.level, spaceBefore: null, spaceAfter: null }, content };
  }
  return { type: "paragraph", attrs, content };
}

export function pdfToDoc(pages: PdfPage[]): JSONContent {
  const body = bodySize(pages.flatMap((p) => p.items));
  const out: JSONContent[] = [];
  let list: JSONContent | null = null;

  for (const page of pages) {
    for (const region of regions(page)) {
      for (const block of blocksOf(region, body)) {
        if (block.kind === "bullet" || block.kind === "number") {
          const type = block.kind === "bullet" ? "bulletList" : "orderedList";
          if (!list || list.type !== type) {
            list = { type, content: [] } as JSONContent;
            out.push(list);
          }
          list.content!.push({ type: "listItem", content: [paragraph({ ...block, spaceBefore: 0 }, body)] });
        } else {
          list = null;
          out.push(paragraph(block, body));
        }
      }
    }
  }
  return { type: "doc", content: out.length ? out : [{ type: "paragraph" }] };
}
