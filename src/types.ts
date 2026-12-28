export type Paper = "a4" | "letter";

/** Page and theme settings saved with each CV. Margins are in millimetres. */
export interface Settings {
  paper: Paper;
  margins: { top: number; right: number; bottom: number; left: number };
  font: string;
  size: number; // body text, in points
  accent: string; // heading colour
}

export const PAPER_MM: Record<Paper, { w: number; h: number }> = {
  a4: { w: 210, h: 297 },
  letter: { w: 215.9, h: 279.4 },
};

export const PX_PER_MM = 96 / 25.4;

/** CSS line height that looks like Word's "single" spacing. */
export const SINGLE_LINE = 1.15;

export const DEFAULT_SETTINGS: Settings = {
  paper: "a4",
  margins: { top: 18, right: 18, bottom: 18, left: 18 },
  font: "Calibri",
  size: 11,
  accent: "#1f4e79",
};

export const FONTS = [
  "Calibri",
  "Arial",
  "Helvetica",
  "Times New Roman",
  "Georgia",
  "Garamond",
  "Cambria",
  "Verdana",
  "Trebuchet MS",
  "Tahoma",
  "Courier New",
];

/** A CSS font stack with a metric-compatible stand-in for Windows fonts. */
export function fontStack(name: string): string {
  const fallback: Record<string, string> = {
    Calibri: "Carlito, 'Segoe UI', Arial, sans-serif",
    Cambria: "Caladea, Georgia, serif",
    Arial: "'Liberation Sans', Helvetica, sans-serif",
    Helvetica: "Arial, 'Liberation Sans', sans-serif",
    "Times New Roman": "'Liberation Serif', Tinos, serif",
    Georgia: "'DejaVu Serif', serif",
    Garamond: "'EB Garamond', Georgia, serif",
    Verdana: "'DejaVu Sans', sans-serif",
    "Trebuchet MS": "'DejaVu Sans', sans-serif",
    Tahoma: "Verdana, 'DejaVu Sans', sans-serif",
    "Courier New": "'Liberation Mono', monospace",
  };
  return `'${name}', ${fallback[name] ?? "sans-serif"}`;
}
