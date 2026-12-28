/** Reads a .docx directly so fonts, sizes, colours and alignment survive. */
import type { JSONContent } from "@tiptap/core";
import JSZip from "jszip";
import { DEFAULT_SETTINGS, SINGLE_LINE, type Settings } from "../types";

type Marks = NonNullable<JSONContent["marks"]>;

interface RunProps {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  caps?: boolean;
  color?: string;
  size?: number;
  font?: string;
  highlight?: string;
  vert?: string;
}

interface ParaProps {
  align?: string;
  before?: number;
  after?: number;
  line?: string;
  indent?: number;
  rtl?: boolean;
  numId?: string;
  level?: number;
  heading?: number;
  breakBefore?: boolean;
  rightTab?: boolean;
}

interface Style {
  basedOn?: string;
  name: string;
  para: ParaProps;
  run: RunProps;
}

const HIGHLIGHTS: Record<string, string> = {
  yellow: "#ffff00", green: "#00ff00", cyan: "#00ffff", magenta: "#ff00ff",
  red: "#ff0000", blue: "#0000ff", lightGray: "#d3d3d3", darkGray: "#a9a9a9",
};

const kids = (el: Element | null | undefined, name?: string) =>
  [...(el?.children ?? [])].filter((c) => !name || c.localName === name);
const kid = (el: Element | null | undefined, name: string) => kids(el, name)[0] as Element | undefined;
const attr = (el: Element | undefined, name: string): string | undefined =>
  el ? [...el.attributes].find((a) => a.localName === name)?.value : undefined;
const val = (el: Element | undefined, name: string) => attr(kid(el, name), "val");
const flag = (el: Element | undefined, name: string): boolean | undefined => {
  const found = kid(el, name);
  if (!found) return undefined;
  return !["0", "false", "none"].includes(attr(found, "val") ?? "true");
};
const clean = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function runProps(rPr: Element | undefined): RunProps {
  if (!rPr) return {};
  const color = val(rPr, "color");
  const size = val(rPr, "sz");
  const highlight = val(rPr, "highlight");
  const fill = attr(kid(rPr, "shd"), "fill");
  return clean({
    bold: flag(rPr, "b"),
    italic: flag(rPr, "i"),
    underline: flag(rPr, "u"),
    strike: flag(rPr, "strike"),
    caps: flag(rPr, "caps"),
    color: color && color !== "auto" ? `#${color.toLowerCase()}` : undefined,
    size: size ? Number(size) / 2 : undefined,
    font: attr(kid(rPr, "rFonts"), "ascii"),
    highlight: highlight ? HIGHLIGHTS[highlight] : fill && fill !== "auto" ? `#${fill.toLowerCase()}` : undefined,
    vert: val(rPr, "vertAlign"),
  });
}

function paraProps(pPr: Element | undefined): ParaProps {
  if (!pPr) return {};
  const spacing = kid(pPr, "spacing");
  const ind = kid(pPr, "ind");
  const numPr = kid(pPr, "numPr");
  const before = attr(spacing, "before");
  const after = attr(spacing, "after");
  const line = attr(spacing, "line");
  const rule = attr(spacing, "lineRule");
  const left = attr(ind, "start") ?? attr(ind, "left");
  const outline = val(pPr, "outlineLvl");
  return clean({
    align: val(pPr, "jc"),
    before: before ? Number(before) / 20 : undefined,
    after: after ? Number(after) / 20 : undefined,
    line: line && (!rule || rule === "auto") ? String(Math.round((Number(line) / 240) * SINGLE_LINE * 100) / 100) : undefined,
    indent: left ? Math.max(0, Math.round(Number(left) / 360)) : undefined,
    rtl: flag(pPr, "bidi"),
    numId: val(numPr, "numId"),
    level: numPr ? Number(val(numPr, "ilvl") ?? 0) : undefined,
    heading: outline && Number(outline) < 3 ? Number(outline) + 1 : undefined,
    breakBefore: flag(pPr, "pageBreakBefore"),
    rightTab: kids(kid(pPr, "tabs")).some((t) => ["right", "end"].includes(attr(t, "val") ?? "")) || undefined,
  });
}

interface Package {
  styles: Map<string, Style>;
  defaults: { para: ParaProps; run: RunProps };
  defaultStyle?: string;
  numbering: Map<string, boolean[]>; // per level: is it numbered?
  rels: Map<string, string>;
  media: Map<string, string>; // relationship id -> data URL
}

function resolveStyle(pkg: Package, id: string | undefined): { para: ParaProps; run: RunProps; name: string } {
  const chain: Style[] = [];
  for (let s = id ? pkg.styles.get(id) : undefined; s && chain.length < 12; s = pkg.styles.get(s.basedOn ?? "")) {
    chain.unshift(s);
  }
  return {
    para: Object.assign({}, ...chain.map((s) => s.para)),
    run: Object.assign({}, ...chain.map((s) => s.run)),
    name: chain[chain.length - 1]?.name ?? "",
  };
}

function marksFor(run: RunProps, base: Settings, heading: number, link?: string, side?: boolean): Marks {
  const marks: Marks = [];
  if (run.bold && !heading) marks.push({ type: "bold" });
  if (run.italic) marks.push({ type: "italic" });
  if (run.underline && !link) marks.push({ type: "underline" });
  if (run.strike) marks.push({ type: "strike" });
  if (run.vert === "subscript") marks.push({ type: "subscript" });
  if (run.vert === "superscript") marks.push({ type: "superscript" });
  if (run.highlight) marks.push({ type: "highlight", attrs: { color: run.highlight } });
  if (link) marks.push({ type: "link", attrs: { href: link } });
  if (side) marks.push({ type: "rightSide" });
  const style: Record<string, string> = {};
  const headingSize = heading ? base.size * [2, 1.18, 1.05][heading - 1] : base.size;
  if (run.size && Math.abs(run.size - headingSize) >= 0.5) style.fontSize = `${run.size}pt`;
  if (run.font && run.font !== base.font) style.fontFamily = run.font;
  if (run.color && !["#000000", heading ? base.accent : ""].includes(run.color)) style.color = run.color;
  if (Object.keys(style).length) marks.push({ type: "textStyle", attrs: style });
  return marks;
}

/** One Word paragraph can become text blocks, pictures, page breaks and text-box contents. */
function readParagraph(p: Element, pkg: Package, base: Settings): { blocks: JSONContent[]; list?: ParaProps } {
  const pPr = kid(p, "pPr");
  const style = resolveStyle(pkg, val(pPr, "pStyle") ?? pkg.defaultStyle);
  const props: ParaProps = { ...pkg.defaults.para, ...style.para, ...paraProps(pPr) };
  const named = /^(?:heading|title)\s*(\d)?$/i.exec(style.name);
  const heading = named ? Math.min(3, Number(named[1] ?? 1)) : (props.heading ?? 0);

  const inline: JSONContent[] = [];
  const after: JSONContent[] = [];
  const before: JSONContent[] = [];
  let side = false;

  const addText = (text: string, run: RunProps, link?: string) => {
    if (!text) return;
    const value = run.caps ? text.toUpperCase() : text;
    const marks = marksFor(run, base, heading, link, side);
    const last = inline[inline.length - 1];
    if (last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) last.text += value;
    else inline.push({ type: "text", text: value, ...(marks.length ? { marks } : {}) });
  };

  const readDrawing = (el: Element) => {
    for (const box of el.getElementsByTagName("*")) {
      if (box.localName === "txbxContent") after.push(...readBody(box, pkg, base));
      if (box.localName === "blip" || box.localName === "imagedata") {
        const src = pkg.media.get(attr(box, "embed") ?? attr(box, "id") ?? "");
        const extent = [...el.getElementsByTagName("*")].find((x) => x.localName === "extent");
        const width = Math.round(Number(attr(extent, "cx") ?? 0) / 9525) || 120;
        const align = props.align === "center" ? "center" : ["right", "end"].includes(props.align ?? "") ? "right" : "left";
        if (src) before.push({ type: "image", attrs: { src, width, align } });
      }
    }
  };

  const walk = (el: Element, link?: string) => {
    for (const child of kids(el)) {
      switch (child.localName) {
        case "r": {
          const rPr = kid(child, "rPr");
          const run: RunProps = {
            ...pkg.defaults.run,
            ...style.run,
            ...resolveStyle(pkg, val(rPr, "rStyle")).run,
            ...runProps(rPr),
          };
          for (const part of kids(child)) {
            if (part.localName === "t") addText(part.textContent ?? "", run, link);
            else if (part.localName === "tab") {
              if (props.rightTab) side = true;
              else addText("    ", run, link);
            } else if (part.localName === "br" || part.localName === "cr") {
              if (attr(part, "type") === "page") after.push({ type: "pageBreak" });
              else inline.push({ type: "hardBreak" });
            } else if (part.localName === "noBreakHyphen") addText("-", run, link);
            else if (part.localName === "sym") addText("•", run, link);
            else if (part.localName === "drawing" || part.localName === "pict") readDrawing(part);
            else if (part.localName === "AlternateContent") {
              const branch = kid(part, "Choice") ?? kid(part, "Fallback");
              if (branch) readDrawing(branch);
            }
          }
          break;
        }
        case "hyperlink":
          walk(child, pkg.rels.get(attr(child, "id") ?? "") ?? link);
          break;
        case "ins":
        case "smartTag":
        case "fldSimple":
          walk(child, link);
          break;
        case "sdt":
          walk(kid(child, "sdtContent") ?? child, link);
          break;
      }
    }
  };
  walk(p);

  const attrs: Record<string, unknown> = {
    spaceBefore: heading ? null : (props.before ?? 0),
    spaceAfter: heading ? null : (props.after ?? 0),
  };
  if (props.line && Number(props.line) !== SINGLE_LINE) attrs.lineHeight = props.line;
  if (props.rtl) attrs.dir = "rtl";
  if (props.indent && !props.numId) attrs.indent = props.indent;
  const align = { center: "center", both: "justify", right: "right", end: "right" }[props.align ?? ""];
  if (align) attrs.textAlign = props.rtl && align === "right" ? "left" : align;

  const list = props.numId && props.numId !== "0" && !heading ? props : undefined;
  const textBlock: JSONContent = {
    type: heading ? "heading" : "paragraph",
    attrs: heading ? { ...attrs, level: heading } : attrs,
    ...(inline.length ? { content: inline } : {}),
  };
  // A paragraph that only held a picture or box should not leave an empty line.
  const keep = inline.length || !(before.length || after.length);
  const blocks = [...(props.breakBefore ? [{ type: "pageBreak" }] : []), ...before, ...(keep ? [textBlock] : []), ...after];
  return { blocks, list: keep && blocks.length === 1 ? list : undefined };
}

function readTable(tbl: Element, pkg: Package, base: Settings): JSONContent | null {
  const rows = kids(tbl, "tr").map((tr) => {
    const cells = kids(tr, "tc")
      .filter((tc) => {
        const merge = kid(kid(tc, "tcPr"), "vMerge");
        return !merge || attr(merge, "val") === "restart";
      })
      .map((tc) => {
        const content = readBody(tc, pkg, base);
        const colspan = Number(val(kid(tc, "tcPr"), "gridSpan") ?? 1);
        return {
          type: "tableCell",
          attrs: { colspan },
          content: content.length ? content : [{ type: "paragraph" }],
        };
      });
    return { type: "tableRow", content: cells };
  });
  const filled = rows.filter((r) => r.content.length);
  return filled.length ? { type: "table", content: filled } : null;
}

function readBody(body: Element, pkg: Package, base: Settings): JSONContent[] {
  const out: JSONContent[] = [];
  // The open list at each nesting level.
  let stack: { level: number; numId: string; node: JSONContent }[] = [];

  for (const el of kids(body)) {
    if (el.localName === "sdt") {
      stack = [];
      out.push(...readBody(kid(el, "sdtContent") ?? el, pkg, base));
    } else if (el.localName === "tbl") {
      stack = [];
      const table = readTable(el, pkg, base);
      if (table) out.push(table);
    } else if (el.localName === "p") {
      const { blocks, list } = readParagraph(el, pkg, base);
      if (!list) {
        stack = [];
        out.push(...blocks);
        continue;
      }
      const level = list.level ?? 0;
      const type = pkg.numbering.get(list.numId!)?.[level] ? "orderedList" : "bulletList";
      while (stack.length && stack[stack.length - 1].level > level) stack.pop();
      let top = stack[stack.length - 1];
      if (top && top.level === level && top.node.type !== type) {
        stack.pop();
        top = stack[stack.length - 1];
      }
      if (!top || top.level < level) {
        const node: JSONContent = { type, content: [] };
        const parent = top?.node.content?.[top.node.content.length - 1];
        if (parent) parent.content!.push(node);
        else out.push(node);
        stack.push({ level, numId: list.numId!, node });
        top = stack[stack.length - 1];
      }
      top.node.content!.push({ type: "listItem", content: blocks });
    }
  }
  return out;
}

export async function importDocx(data: ArrayBuffer): Promise<{ content: JSONContent; settings: Settings }> {
  const zip = await JSZip.loadAsync(data);
  const xml = async (path: string) => {
    const file = zip.file(path);
    return file ? new DOMParser().parseFromString(await file.async("string"), "application/xml").documentElement : undefined;
  };

  const document = await xml("word/document.xml");
  if (!document) throw new Error("This file is not a Word .docx document.");

  const pkg: Package = { styles: new Map(), defaults: { para: {}, run: {} }, numbering: new Map(), rels: new Map(), media: new Map() };

  const styles = await xml("word/styles.xml");
  const docDefaults = kid(styles, "docDefaults");
  pkg.defaults = {
    para: paraProps(kid(kid(docDefaults, "pPrDefault"), "pPr")),
    run: runProps(kid(kid(docDefaults, "rPrDefault"), "rPr")),
  };
  for (const s of kids(styles, "style")) {
    const id = attr(s, "styleId");
    if (!id) continue;
    if (attr(s, "type") === "paragraph" && attr(s, "default") === "1") pkg.defaultStyle = id;
    pkg.styles.set(id, {
      basedOn: val(s, "basedOn"),
      name: val(s, "name") ?? id,
      para: paraProps(kid(s, "pPr")),
      run: runProps(kid(s, "rPr")),
    });
  }

  const numbering = await xml("word/numbering.xml");
  const abstracts = new Map(
    kids(numbering, "abstractNum").map((a) => [
      attr(a, "abstractNumId"),
      kids(a, "lvl").map((l) => !["bullet", "none"].includes(val(l, "numFmt") ?? "bullet")),
    ]),
  );
  for (const n of kids(numbering, "num")) {
    pkg.numbering.set(attr(n, "numId")!, abstracts.get(val(n, "abstractNumId")) ?? []);
  }

  const readRels = async (part: string) => {
    pkg.rels = new Map();
    pkg.media = new Map();
    for (const r of kids(await xml(`word/_rels/${part}.rels`))) {
      const id = attr(r, "Id")!;
      const target = attr(r, "Target")!;
      if (attr(r, "TargetMode") === "External") {
        if (/^(https?|mailto|tel):/i.test(target)) pkg.rels.set(id, target);
        continue;
      }
      pkg.rels.set(id, target);
      const ext = /\.(png|jpe?g|gif|bmp)$/i.exec(target)?.[1]?.toLowerCase();
      const file = ext && zip.file(target.startsWith("/") ? target.slice(1) : `word/${target}`);
      if (file) pkg.media.set(id, `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${await file.async("base64")}`);
    }
  };

  const body = kid(document, "body")!;
  const sectPr = kid(body, "sectPr");
  const size = kid(sectPr, "pgSz");
  const margin = kid(sectPr, "pgMar");
  const mm = (value: string | undefined, fallback: number) =>
    value ? Math.round(Math.max(0, (Number(value) / 1440) * 25.4)) : fallback;
  const normal = resolveStyle(pkg, pkg.defaultStyle);
  const run = { ...pkg.defaults.run, ...normal.run };
  const h2 = [...pkg.styles.keys()].map((id) => resolveStyle(pkg, id)).find((s) => /^heading 2$/i.test(s.name));
  const d = DEFAULT_SETTINGS.margins;
  const settings: Settings = {
    paper: Math.abs(Number(attr(size, "w") ?? 11906) - 12240) < 60 ? "letter" : "a4",
    margins: {
      top: mm(attr(margin, "top"), d.top),
      right: mm(attr(margin, "right"), d.right),
      bottom: mm(attr(margin, "bottom"), d.bottom),
      left: mm(attr(margin, "left"), d.left),
    },
    font: run.font ?? DEFAULT_SETTINGS.font,
    size: run.size ?? DEFAULT_SETTINGS.size,
    accent: h2?.run.color ?? DEFAULT_SETTINGS.accent,
  };

  // Many CVs keep the name and contact details in the page header.
  const content: JSONContent[] = [];
  await readRels("document.xml");
  const rels = { rels: pkg.rels, media: pkg.media };
  const reference = kids(sectPr, "headerReference").find((h) => attr(h, "type") === "first") ?? kid(sectPr, "headerReference");
  const headerPath = reference && rels.rels.get(attr(reference, "id") ?? "");
  if (headerPath) {
    const header = await xml(`word/${headerPath}`);
    await readRels(headerPath);
    if (header) {
      content.push(...readBody(header, pkg, settings).filter((b) => b.type !== "paragraph" || b.content));
    }
    Object.assign(pkg, rels);
  }
  content.push(...readBody(body, pkg, settings));

  return { content: { type: "doc", content: content.length ? content : [{ type: "paragraph" }] }, settings };
}
