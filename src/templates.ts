import type { JSONContent } from "@tiptap/core";
import { DEFAULT_SETTINGS, type Settings } from "./types";

export interface Template {
  id: string;
  name: string;
  settings: Settings;
  content: JSONContent;
}

const text = (t: string, ...marks: JSONContent["marks"] & object): JSONContent => ({
  type: "text",
  text: t,
  ...(marks.length ? { marks } : {}),
});
const bold = { type: "bold" };
const italic = { type: "italic" };
const right = { type: "rightSide" };
const p = (content: (JSONContent | string)[], attrs?: object): JSONContent => ({
  type: "paragraph",
  ...(attrs ? { attrs } : {}),
  content: content.map((c) => (typeof c === "string" ? text(c) : c)),
});
const h = (level: number, t: string, attrs?: object): JSONContent => ({
  type: "heading",
  attrs: { level, ...attrs },
  content: [text(t)],
});
const ul = (...items: string[]): JSONContent => ({
  type: "bulletList",
  content: items.map((i) => ({ type: "listItem", content: [p([i])] })),
});
const job = (title: string, place: string, dates: string): JSONContent =>
  p([text(title, bold), ` · ${place}`, text(dates, right)]);

function english(centered: boolean): JSONContent {
  const a = centered ? { textAlign: "center" } : undefined;
  return {
    type: "doc",
    content: [
      h(1, "Your Name", a),
      p(["Job title you want"], a),
      p(["you@example.com  |  +000 000 000 000  |  City, Country  |  linkedin.com/in/yourname"], a),
      h(2, "Profile"),
      p([
        "Two or three sentences about who you are, what you are best at, and the kind of role you are looking for.",
      ]),
      h(2, "Experience"),
      job("Job title", "Company name", "2023 – Present"),
      ul(
        "Start with an action word and say what you achieved.",
        "Add numbers where you can, such as time saved or customers served.",
      ),
      job("Earlier job title", "Company name", "2020 – 2023"),
      ul("What you were responsible for.", "Something you improved or built."),
      h(2, "Education"),
      job("Degree or diploma", "University name", "2016 – 2020"),
      p([text("Relevant courses, projects or honours.", italic)]),
      h(2, "Skills"),
      ul("First skill group: list the tools you use well", "Second skill group: list more"),
      h(2, "Languages"),
      p(["Arabic (native) · English (fluent)"]),
    ],
  };
}

const arabic: JSONContent = {
  type: "doc",
  content: [
    h(1, "الاسم الكامل", { dir: "rtl" }),
    p(["المسمى الوظيفي المطلوب"], { dir: "rtl" }),
    p(["you@example.com  |  +000 000 000 000  |  المدينة، البلد"], { dir: "rtl" }),
    h(2, "نبذة مختصرة", { dir: "rtl" }),
    p(["جملتان أو ثلاث عن خبرتك ونقاط قوتك والوظيفة التي تبحث عنها."], { dir: "rtl" }),
    h(2, "الخبرة العملية", { dir: "rtl" }),
    p([text("المسمى الوظيفي", bold), " · اسم الشركة", text("2023 – الآن", right)], { dir: "rtl" }),
    { ...ul(), content: ["إنجاز حققته مع أرقام إن أمكن.", "مسؤولية رئيسية قمت بها."].map((t) => ({
      type: "listItem",
      content: [p([t], { dir: "rtl" })],
    })) },
    h(2, "التعليم", { dir: "rtl" }),
    p([text("الشهادة", bold), " · اسم الجامعة", text("2016 – 2020", right)], { dir: "rtl" }),
    h(2, "المهارات واللغات", { dir: "rtl" }),
    p(["العربية (اللغة الأم) · الإنجليزية (بطلاقة)"], { dir: "rtl" }),
  ],
};

export const TEMPLATES: Template[] = [
  { id: "classic", name: "Classic", settings: DEFAULT_SETTINGS, content: english(false) },
  {
    id: "centred",
    name: "Centred serif",
    settings: { ...DEFAULT_SETTINGS, font: "Georgia", size: 10.5, accent: "#7a2e2e" },
    content: english(true),
  },
  { id: "arabic", name: "عربي", settings: { ...DEFAULT_SETTINGS, font: "Arial" }, content: arabic },
  {
    id: "blank",
    name: "Blank page",
    settings: DEFAULT_SETTINGS,
    content: { type: "doc", content: [{ type: "paragraph" }] },
  },
];
