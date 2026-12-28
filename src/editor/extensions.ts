import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyleKit } from "@tiptap/extension-text-style";
import StarterKit from "@tiptap/starter-kit";
import { Find } from "./find";
import { PageBreak, ParagraphFormat, RightSide } from "./formatting";
import { Pagination, type PageGeometry } from "./pagination";

const CvImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: { default: 120, parseHTML: (el) => Number(el.getAttribute("width")) || 120 },
      align: {
        default: "left",
        parseHTML: (el) => el.getAttribute("data-align") ?? "left",
        renderHTML: (a) => ({ "data-align": a.align }),
      },
    };
  },
});

export function extensions(geometry: () => PageGeometry, onPages: (n: number) => void) {
  return [
    StarterKit.configure({
      code: false,
      codeBlock: false,
      blockquote: false,
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true },
    }),
    TextStyleKit.configure({ lineHeight: false, backgroundColor: false }),
    Highlight.configure({ multicolor: true }),
    Subscript,
    Superscript,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TableKit.configure({ table: { resizable: true } }),
    CvImage.configure({ allowBase64: true }),
    ParagraphFormat,
    RightSide,
    PageBreak,
    Find,
    Pagination.configure({ geometry, onPages }),
  ];
}
