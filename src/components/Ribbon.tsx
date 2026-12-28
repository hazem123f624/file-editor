import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { useState, type ReactNode } from "react";
import { INDENT_PT } from "../editor/formatting";
import { TEMPLATES } from "../templates";
import { FONTS, fontStack, SINGLE_LINE, type Settings } from "../types";

export interface Actions {
  newFrom: (templateId: string) => void;
  open: () => void;
  saveDocx: () => void;
  savePdf: () => void;
  picture: () => void;
  find: () => void;
  link: () => void;
  painter: () => void;
}

interface Props {
  editor: Editor;
  settings: Settings;
  onSettings: (s: Settings) => void;
  actions: Actions;
  painting: boolean;
  spellcheck: boolean;
  onSpellcheck: (on: boolean) => void;
}

const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48];
const SYMBOLS = ["•", "–", "—", "·", "|", "✓", "★", "→", "©", "®", "™", "°", "€", "£", "☎", "✉"];
const TABS = ["File", "Home", "Insert", "Layout", "Review"] as const;

function Button(props: {
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`btn${props.active ? " active" : ""}${props.wide ? " wide" : ""}`}
      title={props.title}
      aria-label={props.title}
      aria-pressed={props.active}
      disabled={props.disabled}
      // Keep the text selection in the page while clicking the toolbar.
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="group">
    <div className="group-body">{children}</div>
    <div className="group-label">{label}</div>
  </div>
);

function AlignIcon({ kind }: { kind: string }) {
  const short: Record<string, [number, number]> = {
    left: [2, 9],
    center: [4.5, 9],
    right: [7, 9],
    justify: [2, 14],
  };
  const [x, w] = short[kind];
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      {[3, 7, 11, 15].map((y, i) => (
        <rect key={y} y={y - 0.75} x={i % 2 ? x : 2} width={i % 2 ? w : 14} height="1.5" fill="currentColor" />
      ))}
    </svg>
  );
}

function changeCase(editor: Editor, how: "upper" | "lower" | "title") {
  const { from, to, empty } = editor.state.selection;
  if (empty) return;
  const tr = editor.state.tr;
  editor.state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return;
    const start = Math.max(from, pos);
    const end = Math.min(to, pos + node.nodeSize);
    const old = node.text!.slice(start - pos, end - pos);
    const next =
      how === "upper"
        ? old.toUpperCase()
        : how === "lower"
          ? old.toLowerCase()
          : old.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
    // Only same-length changes keep the positions lined up.
    if (next !== old && next.length === old.length) {
      tr.replaceWith(start, end, editor.schema.text(next, node.marks));
    }
  });
  editor.view.dispatch(tr);
  editor.commands.setTextSelection({ from, to });
}

export default function Ribbon({ editor, settings, onSettings, actions, painting, spellcheck, onSpellcheck }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Home");

  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const block = e.isActive("heading") ? e.getAttributes("heading") : e.getAttributes("paragraph");
      const text = e.getAttributes("textStyle");
      const level = [1, 2, 3].find((l) => e.isActive("heading", { level: l }));
      return {
        block,
        level: level ?? 0,
        font: (text.fontFamily as string | undefined)?.split(",")[0].replace(/['"]/g, ""),
        size: text.fontSize ? parseFloat(text.fontSize) : undefined,
        color: (text.color as string | undefined) ?? "#000000",
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        underline: e.isActive("underline"),
        strike: e.isActive("strike"),
        sub: e.isActive("subscript"),
        sup: e.isActive("superscript"),
        bullet: e.isActive("bulletList"),
        ordered: e.isActive("orderedList"),
        right: e.isActive("rightSide"),
        link: e.isActive("link"),
        table: e.isActive("table"),
        image: e.isActive("image"),
        imageWidth: e.getAttributes("image").width as number | undefined,
        undo: e.can().undo(),
        redo: e.can().redo(),
        align: ["center", "right", "justify"].find((a) => e.isActive({ textAlign: a })) ?? "left",
      };
    },
  });

  const chain = () => editor.chain().focus();
  const headingScale = s.level ? [2, 1.18, 1.05][s.level - 1] : 1;
  const size = s.size ?? Math.round(settings.size * headingScale * 2) / 2;
  const setSize = (n: number) => chain().setFontSize(`${n}pt`).run();
  const step = (dir: 1 | -1) =>
    setSize(dir > 0 ? (SIZES.find((n) => n > size) ?? 48) : ([...SIZES].reverse().find((n) => n < size) ?? 8));
  const setBlock = (attrs: Record<string, unknown>) =>
    chain().updateAttributes("paragraph", attrs).updateAttributes("heading", attrs).run();

  const indent = (by: 1 | -1) => {
    if (editor.isActive("listItem")) {
      if (by > 0) chain().sinkListItem("listItem").run();
      else chain().liftListItem("listItem").run();
    } else setBlock({ indent: Math.min(8, Math.max(0, (s.block.indent ?? 0) + by)) });
  };

  const setStyle = (level: number) => {
    const c = chain();
    // Drop hand-set sizes so the style shows through.
    c.unsetFontSize();
    if (level) c.setHeading({ level: level as 1 | 2 | 3 }).run();
    else c.setParagraph().run();
  };

  return (
    <header className="ribbon">
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t} type="button" className={t === tab ? "tab active" : "tab"} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>

      <div className="tools">
        {tab === "File" && (
          <>
            <Group label="New CV">
              {TEMPLATES.map((t) => (
                <Button key={t.id} wide title={`New: ${t.name}`} onClick={() => actions.newFrom(t.id)}>
                  {t.name}
                </Button>
              ))}
            </Group>
            <Group label="Open">
              <Button wide title="Open a PDF or Word file" onClick={actions.open}>
                📂 Open PDF / Word
              </Button>
            </Group>
            <Group label="Save">
              <Button wide title="Save as PDF (Ctrl+P)" onClick={actions.savePdf}>
                Save PDF
              </Button>
              <Button wide title="Save as Word (Ctrl+S)" onClick={actions.saveDocx}>
                Save Word
              </Button>
            </Group>
          </>
        )}

        {tab === "Home" && (
          <>
            <Group label="Clipboard">
              <Button title="Undo (Ctrl+Z)" disabled={!s.undo} onClick={() => chain().undo().run()}>
                ↶
              </Button>
              <Button title="Redo (Ctrl+Y)" disabled={!s.redo} onClick={() => chain().redo().run()}>
                ↷
              </Button>
              <Button title="Format painter: copy this look to the next selection" active={painting} onClick={actions.painter}>
                🖌
              </Button>
              <Button title="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().run()}>
                ⌫
              </Button>
            </Group>

            <Group label="Font">
              <select
                className="font"
                title="Font"
                value={s.font ?? settings.font}
                onChange={(e) => chain().setFontFamily(e.target.value).run()}
              >
                {[...new Set([s.font ?? settings.font, ...FONTS])].map((f) => (
                  <option key={f} value={f} style={{ fontFamily: fontStack(f) }}>
                    {f}
                  </option>
                ))}
              </select>
              <select title="Font size" value={size} onChange={(e) => setSize(Number(e.target.value))}>
                {[...new Set([size, ...SIZES])].sort((a, b) => a - b).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <Button title="Bigger text" onClick={() => step(1)}>A▲</Button>
              <Button title="Smaller text" onClick={() => step(-1)}>A▼</Button>
              <span className="break" />
              <Button title="Bold (Ctrl+B)" active={s.bold} onClick={() => chain().toggleBold().run()}><b>B</b></Button>
              <Button title="Italic (Ctrl+I)" active={s.italic} onClick={() => chain().toggleItalic().run()}><i>I</i></Button>
              <Button title="Underline (Ctrl+U)" active={s.underline} onClick={() => chain().toggleUnderline().run()}><u>U</u></Button>
              <Button title="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}><s>S</s></Button>
              <Button title="Subscript" active={s.sub} onClick={() => chain().unsetSuperscript().toggleSubscript().run()}>x₂</Button>
              <Button title="Superscript" active={s.sup} onClick={() => chain().unsetSubscript().toggleSuperscript().run()}>x²</Button>
              <label className="colour" title="Text colour">
                <span style={{ borderBottomColor: s.color }}>A</span>
                <input type="color" value={s.color.startsWith("#") ? s.color : "#000000"} onChange={(e) => chain().setColor(e.target.value).run()} />
              </label>
              <Button title="Highlight" onClick={() => chain().toggleHighlight({ color: "#ffff00" }).run()}>
                <mark>ab</mark>
              </Button>
              <select title="Change case" value="" onChange={(e) => changeCase(editor, e.target.value as "upper")}>
                <option value="" disabled>Aa</option>
                <option value="upper">UPPERCASE</option>
                <option value="lower">lowercase</option>
                <option value="title">Capitalise Each Word</option>
              </select>
            </Group>

            <Group label="Paragraph">
              <Button title="Bullets" active={s.bullet} onClick={() => chain().toggleBulletList().run()}>• ≡</Button>
              <Button title="Numbering" active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>1. ≡</Button>
              <Button title={`Less indent (${INDENT_PT}pt)`} onClick={() => indent(-1)}>⇤</Button>
              <Button title="More indent" onClick={() => indent(1)}>⇥</Button>
              <Button title="Left to right" active={s.block.dir !== "rtl"} onClick={() => setBlock({ dir: null })}>¶→</Button>
              <Button title="Right to left (Arabic)" active={s.block.dir === "rtl"} onClick={() => setBlock({ dir: "rtl" })}>←¶</Button>
              <span className="break" />
              {(["left", "center", "right", "justify"] as const).map((a) => (
                <Button key={a} title={`Align ${a}`} active={s.align === a} onClick={() => chain().setTextAlign(a).run()}>
                  <AlignIcon kind={a} />
                </Button>
              ))}
              <Button
                title="Move selected text to the far side of the line (for dates)"
                active={s.right}
                wide
                onClick={() => chain().toggleMark("rightSide").run()}
              >
                Date ⇥
              </Button>
              <select title="Line spacing" value={s.block.lineHeight ?? ""} onChange={(e) => setBlock({ lineHeight: e.target.value || null })}>
                <option value="">Spacing</option>
                {[1, 1.15, 1.5, 2].map((v) => (
                  <option key={v} value={String(Math.round(v * SINGLE_LINE * 100) / 100)}>{v}</option>
                ))}
              </select>
              <select
                title="Space after paragraph"
                value={s.block.spaceAfter ?? ""}
                onChange={(e) => setBlock({ spaceAfter: e.target.value === "" ? null : Number(e.target.value) })}
              >
                <option value="">After</option>
                {[...new Set([0, 3, 6, 9, 12, ...(s.block.spaceAfter != null ? [s.block.spaceAfter as number] : [])])]
                  .sort((a, b) => a - b)
                  .map((v) => (
                    <option key={v} value={v}>{v} pt</option>
                  ))}
              </select>
            </Group>

            <Group label="Styles">
              {["Normal", "Name", "Section", "Subsection"].map((name, level) => (
                <Button key={name} wide title={`${name} style`} active={s.level === level} onClick={() => setStyle(level)}>
                  {name}
                </Button>
              ))}
            </Group>

            <Group label="Editing">
              <Button wide title="Find and replace (Ctrl+F)" onClick={actions.find}>🔍 Find</Button>
            </Group>
          </>
        )}

        {tab === "Insert" && (
          <>
            <Group label="Insert">
              <Button wide title="Picture" onClick={actions.picture}>🖼 Picture</Button>
              <Button wide title="Link" active={s.link} onClick={actions.link}>🔗 Link</Button>
              <Button wide title="Table" onClick={() => chain().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run()}>▦ Table</Button>
              <Button wide title="Horizontal line" onClick={() => chain().setHorizontalRule().run()}>― Line</Button>
              <Button wide title="Page break" onClick={() => chain().insertContent([{ type: "pageBreak" }, { type: "paragraph" }]).run()}>⤓ Page break</Button>
            </Group>
            <Group label="Symbols">
              {SYMBOLS.map((c) => (
                <Button key={c} title={`Insert ${c}`} onClick={() => chain().insertContent({ type: "text", text: c }).run()}>{c}</Button>
              ))}
            </Group>
            {s.table && (
              <Group label="Table">
                <Button wide title="Add row" onClick={() => chain().addRowAfter().run()}>+ Row</Button>
                <Button wide title="Add column" onClick={() => chain().addColumnAfter().run()}>+ Column</Button>
                <Button wide title="Delete row" onClick={() => chain().deleteRow().run()}>− Row</Button>
                <Button wide title="Delete column" onClick={() => chain().deleteColumn().run()}>− Column</Button>
                <Button wide title="Delete table" onClick={() => chain().deleteTable().run()}>Delete table</Button>
              </Group>
            )}
            {s.image && (
              <Group label="Picture">
                <input
                  type="range"
                  min={40}
                  max={400}
                  title="Picture width"
                  value={s.imageWidth ?? 120}
                  onChange={(e) => editor.commands.updateAttributes("image", { width: Number(e.target.value) })}
                />
                {["left", "center", "right"].map((a) => (
                  <Button key={a} title={`Picture ${a}`} onClick={() => chain().updateAttributes("image", { align: a }).run()}>
                    <AlignIcon kind={a} />
                  </Button>
                ))}
              </Group>
            )}
          </>
        )}

        {tab === "Layout" && (
          <>
            <Group label="Paper">
              <select title="Paper size" value={settings.paper} onChange={(e) => onSettings({ ...settings, paper: e.target.value as Settings["paper"] })}>
                <option value="a4">A4</option>
                <option value="letter">US Letter</option>
              </select>
            </Group>
            <Group label="Margins (mm)">
              {(["top", "bottom", "left", "right"] as const).map((side) => (
                <label key={side} className="field">
                  {side}
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={settings.margins[side]}
                    onChange={(e) =>
                      onSettings({
                        ...settings,
                        margins: { ...settings.margins, [side]: Math.min(50, Math.max(0, Number(e.target.value))) },
                      })
                    }
                  />
                </label>
              ))}
            </Group>
            <Group label="Whole document">
              <label className="field">
                Font
                <select value={settings.font} onChange={(e) => onSettings({ ...settings, font: e.target.value })}>
                  {[...new Set([settings.font, ...FONTS])].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Size
                <select value={settings.size} onChange={(e) => onSettings({ ...settings, size: Number(e.target.value) })}>
                  {[...new Set([settings.size, 9, 9.5, 10, 10.5, 11, 11.5, 12])].sort((a, b) => a - b).map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Heading colour
                <input type="color" value={settings.accent} onChange={(e) => onSettings({ ...settings, accent: e.target.value })} />
              </label>
            </Group>
          </>
        )}

        {tab === "Review" && (
          <>
            <Group label="Proofing">
              <Button wide title="Spelling check" active={spellcheck} onClick={() => onSpellcheck(!spellcheck)}>
                ✓ Spelling
              </Button>
              <Button wide title="Find and replace" onClick={actions.find}>🔍 Find & replace</Button>
              <Button wide title="Select everything" onClick={() => chain().selectAll().run()}>Select all</Button>
            </Group>
          </>
        )}
      </div>
    </header>
  );
}
