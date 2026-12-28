// @vitest-environment jsdom
import { getSchema, type JSONContent } from "@tiptap/core";
import { Packer } from "docx";
import { describe, expect, it } from "vitest";
import { extensions } from "../src/editor/extensions";
import { findMatches } from "../src/editor/find";
import { layoutPages, PAGE_GAP } from "../src/editor/pagination";
import { buildDocx } from "../src/io/docxExport";
import { importDocx } from "../src/io/docxImport";
import { pdfToDoc, type PdfText } from "../src/io/pdfLayout";
import { TEMPLATES } from "../src/templates";

const schema = getSchema(extensions(() => ({ pageHeight: 1000, top: 50, bottom: 50 }), () => {}));
const check = (doc: JSONContent) => schema.nodeFromJSON(doc).check();
const plain = (doc: JSONContent) => {
  const node = schema.nodeFromJSON(doc);
  return node.textBetween(0, node.content.size, "\n");
};

const roundTrip = async (doc: JSONContent, settings = TEMPLATES[0].settings) => {
  const buffer = await Packer.toBuffer(buildDocx(doc, settings));
  return importDocx(new Uint8Array(buffer).buffer as ArrayBuffer);
};

describe("Word files", () => {
  it.each(TEMPLATES)("keeps the words and page setup of the $id template", async (t) => {
    check(t.content);
    const back = await roundTrip(t.content, t.settings);
    check(back.content);
    expect(plain(back.content)).toBe(plain(t.content));
    expect(back.settings).toMatchObject({
      font: t.settings.font,
      size: t.settings.size,
      margins: t.settings.margins,
      paper: "a4",
    });
  });

  it("keeps formatting", async () => {
    const marks = [
      { type: "bold" },
      { type: "italic" },
      { type: "underline" },
      { type: "textStyle", attrs: { color: "#ff0000", fontSize: "16pt", fontFamily: "Arial" } },
    ];
    const item = (t: string, extra: JSONContent[] = []) => ({
      type: "listItem",
      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }, ...extra],
    });
    const { content } = await roundTrip({
      type: "doc",
      content: [
        { type: "paragraph", attrs: { textAlign: "center", lineHeight: "1.73" }, content: [{ type: "text", text: "styled", marks }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Engineer" },
            { type: "text", text: "2024", marks: [{ type: "rightSide" }] },
          ],
        },
        { type: "orderedList", content: [item("one", [{ type: "bulletList", content: [item("nested")] }]), item("two")] },
        {
          type: "table",
          content: [
            { type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "cell" }] }] }] },
          ],
        },
      ],
    });
    check(content);
    const [styled, job, list, table] = content.content!;
    expect(styled.attrs).toMatchObject({ textAlign: "center", lineHeight: "1.73" });
    expect(styled.content![0].marks).toEqual(expect.arrayContaining(marks));
    expect(job.content![1].marks).toEqual([{ type: "rightSide" }]);
    expect(list.type).toBe("orderedList");
    expect(list.content).toHaveLength(2);
    expect(list.content![0].content![1].type).toBe("bulletList");
    expect(table.type).toBe("table");
  });

  it("rejects a file that is not a Word document", async () => {
    await expect(importDocx(new TextEncoder().encode("hello").buffer as ArrayBuffer)).rejects.toThrow();
  });
});

describe("opening a PDF", () => {
  const item = (text: string, x: number, y: number, more: Partial<PdfText> = {}): PdfText => ({
    text, x, y, width: text.length * 5, size: 10, font: "Arial", bold: false, italic: false, ...more,
  });

  it("rebuilds headings, wrapped paragraphs, lists and right-hand dates", () => {
    const long = "a".repeat(98);
    const doc = pdfToDoc([
      {
        width: 595,
        height: 842,
        items: [
          item("Sam Lee", 50, 60, { size: 22, bold: true, width: 100 }),
          item("EXPERIENCE", 50, 100, { bold: true }),
          item("Designer at Acme", 50, 120),
          item("2020 - 2024", 485, 120, { width: 55 }),
          item("•", 50, 134),
          item("Built the thing", 62, 134),
          item("and kept it running", 62, 147),
          item(long, 50, 180, { width: 490 }),
          item("wraps here.", 50, 193),
        ],
      },
    ]);
    check(doc);
    expect(doc.content!.map((n) => n.type)).toEqual(["heading", "heading", "paragraph", "bulletList", "paragraph"]);
    const [, , job, list, para] = doc.content!;
    expect(job.content!.at(-1)).toMatchObject({ text: "2020 - 2024", marks: [{ type: "rightSide" }] });
    expect(plain({ type: "doc", content: [list] })).toContain("Built the thing and kept it running");
    expect(plain({ type: "doc", content: [para] })).toBe(`${long} wraps here.`);
  });

  it("joins Arabic letters into words, right to left", () => {
    // Placed left to right on the page, one letter per piece: "بحر من" reads from the right.
    const letter = (t: string, x: number) => item(t, x, 50, { width: 5 });
    const doc = pdfToDoc([
      { width: 595, height: 842, items: [letter("ن", 480), letter("م", 485), letter("ر", 494), letter("ح", 499), letter("ب", 504)] },
    ]);
    expect(plain(doc)).toBe("بحر من");
  });

  it("reads a two-column page one column at a time", () => {
    const items = Array.from({ length: 10 }, (_, i) => [
      item(`side ${i}`, 40, 100 + i * 30, { width: 100 }),
      item(`main text number ${i}`, 220, 100 + i * 30, { width: 250 }),
    ]).flat();
    const text = plain(pdfToDoc([{ width: 595, height: 842, items }]));
    expect(text.indexOf("side 9")).toBeLessThan(text.indexOf("main text number 0"));
  });
});

describe("pages", () => {
  const g = { pageHeight: 1000, top: 50, bottom: 50 };
  const stack = (...heights: number[]) =>
    heights.map((height, i) => ({ height, top: heights.slice(0, i).reduce((a, b) => a + b, 0) }));

  it("moves a block that does not fit to the next sheet", () => {
    const { pushes, pages } = layoutPages(stack(500, 300, 300), g);
    expect(pages).toBe(2);
    expect(pushes).toEqual([0, 0, 1000 + PAGE_GAP - 800]);
  });

  it("honours page breaks and keeps a heading with its text", () => {
    const [a, b] = stack(10, 10);
    expect(layoutPages([{ ...a, isBreak: true }, b], g).pushes[1]).toBe(1000 + PAGE_GAP - 10);
    const units = stack(850, 40, 100);
    units[1] = { ...units[1], keepWithNext: true } as (typeof units)[number];
    expect(layoutPages(units, g).pushes[1]).toBeGreaterThan(0);
  });

  it("never leaves a block in the bottom margin", () => {
    // The second block starts 10px below the end of the first sheet's text area.
    const { pushes } = layoutPages([{ height: 900, top: 0 }, { height: 20, top: 910 }], g);
    expect(pushes[1]).toBe(1000 + PAGE_GAP - 910);
  });

  it("counts the sheets under a block taller than a page", () => {
    expect(layoutPages(stack(2000), g).pages).toBe(3);
  });
});

describe("find", () => {
  it("finds every match, ignoring case unless asked", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Java java" }] }],
    });
    expect(findMatches(doc, "java", false)).toHaveLength(2);
    expect(findMatches(doc, "java", true)).toEqual([{ from: 6, to: 10 }]);
  });
});
