import { Extension, Mark, Node, mergeAttributes } from "@tiptap/core";

export interface BlockAttrs {
  lineHeight: string | null;
  spaceBefore: number | null; // points
  spaceAfter: number | null; // points
  indent: number; // steps of 0.25in
  dir: "rtl" | "ltr" | null;
}

export const INDENT_PT = 18;
const BLOCKS = ["paragraph", "heading"];

/** Paragraph settings that Word keeps in its Paragraph box. */
export const ParagraphFormat = Extension.create({
  name: "paragraphFormat",
  addGlobalAttributes() {
    return [
      {
        types: BLOCKS,
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (el) => el.style.lineHeight || null,
            renderHTML: (a) => (a.lineHeight ? { style: `line-height: ${a.lineHeight}` } : {}),
          },
          spaceBefore: {
            default: null,
            parseHTML: (el) => parseFloat(el.style.marginTop) || null,
            renderHTML: (a) => (a.spaceBefore != null ? { style: `margin-top: ${a.spaceBefore}pt` } : {}),
          },
          spaceAfter: {
            default: null,
            parseHTML: (el) => parseFloat(el.style.marginBottom) || null,
            renderHTML: (a) => (a.spaceAfter != null ? { style: `margin-bottom: ${a.spaceAfter}pt` } : {}),
          },
          indent: {
            default: 0,
            parseHTML: (el) => Math.round((parseFloat(el.style.marginInlineStart) || 0) / INDENT_PT),
            renderHTML: (a) => (a.indent ? { style: `margin-inline-start: ${a.indent * INDENT_PT}pt` } : {}),
          },
          dir: {
            default: null,
            parseHTML: (el) => el.getAttribute("dir"),
            renderHTML: (a) => (a.dir ? { dir: a.dir } : {}),
          },
        },
      },
    ];
  },
});

/** Text pushed to the far side of its line, e.g. the dates beside a job title. */
export const RightSide = Mark.create({
  name: "rightSide",
  parseHTML: () => [{ tag: "span[data-right]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-right": "" }), 0],
});

export const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: "div[data-break]" }],
  renderHTML: () => ["div", { "data-break": "", contenteditable: "false" }],
});
