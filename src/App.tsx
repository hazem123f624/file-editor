import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import FindBar from "./components/FindBar";
import OriginalPane from "./components/OriginalPane";
import Ribbon, { type Actions } from "./components/Ribbon";
import { extensions } from "./editor/extensions";
import { PAGE_GAP } from "./editor/pagination";
import { exportDocx } from "./io/docxExport";
import { importDocx } from "./io/docxImport";
import { importPdf } from "./io/pdfImport";
import { download, loadCv, storeCv } from "./storage";
import { TEMPLATES } from "./templates";
import { fontStack, PAPER_MM, PX_PER_MM, type Settings } from "./types";

const saved = loadCv();
const initial = saved ?? { name: "My CV", settings: TEMPLATES[0].settings, content: TEMPLATES[0].content };

type Painter = { marks: readonly import("@tiptap/pm/model").Mark[] } | null;

export default function App() {
  const [name, setName] = useState(initial.name);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [pages, setPages] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [status, setStatus] = useState("Saved");
  const [notice, setNotice] = useState("");
  const [finding, setFinding] = useState(false);
  const [spellcheck, setSpellcheck] = useState(true);
  const [original, setOriginal] = useState<ArrayBuffer | null>(null);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [painter, setPainter] = useState<Painter>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const saveTimer = useRef<number>(undefined);

  const paper = PAPER_MM[settings.paper];
  const geometry = useRef({ pageHeight: 0, top: 0, bottom: 0 });
  geometry.current = {
    pageHeight: paper.h * PX_PER_MM,
    top: settings.margins.top * PX_PER_MM,
    bottom: settings.margins.bottom * PX_PER_MM,
  };

  const ext = useMemo(() => extensions(() => geometry.current, setPages), []);
  const editor = useEditor({
    extensions: ext,
    content: initial.content,
    editorProps: { attributes: { class: "doc", "aria-label": "CV page" } },
  });

  // The latest name and settings, for the delayed save.
  const latest = useRef({ name, settings });
  latest.current = { name, settings };

  const saveNow = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    const ok = storeCv({ ...latest.current, content: editor.getJSON() });
    setStatus(ok ? "Saved" : "Not saved: browser storage is full. Use Save Word to keep it.");
  }, [editor]);

  const scheduleSave = useCallback(() => {
    setStatus("Saving…");
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(saveNow, 500);
  }, [saveNow]);

  useEffect(() => {
    if (!editor) return;
    editor.on("update", scheduleSave);
    const flush = () => saveTimer.current !== undefined && saveNow();
    window.addEventListener("pagehide", flush);
    return () => {
      editor.off("update", scheduleSave);
      window.removeEventListener("pagehide", flush);
    };
  }, [editor, scheduleSave, saveNow]);

  useEffect(scheduleSave, [name, settings, scheduleSave]);

  useEffect(() => {
    editor?.view.dom.setAttribute("spellcheck", String(spellcheck));
    // Margins and fonts move text, so lay the pages out again.
    if (editor) editor.view.dispatch(editor.state.tr);
  }, [editor, spellcheck, settings, zoom]);

  // Format painter: apply the copied look to the next selection made.
  useEffect(() => {
    if (!editor || !painter) return;
    const apply = () => {
      const { from, to, empty } = editor.state.selection;
      if (empty) return;
      const tr = editor.state.tr.removeMark(from, to);
      for (const mark of painter.marks) tr.addMark(from, to, mark);
      editor.view.dispatch(tr);
      setPainter(null);
    };
    const onUp = () => window.setTimeout(apply);
    editor.view.dom.addEventListener("mouseup", onUp);
    return () => editor.view.dom.removeEventListener("mouseup", onUp);
  }, [editor, painter]);

  const replaceDocument = useCallback(
    (title: string, next: Settings, content: object) => {
      if (!editor) return;
      setName(title);
      setSettings(next);
      // One undo step brings the previous CV back.
      editor.chain().focus().setContent(content, { emitUpdate: true }).setTextSelection(0).run();
    },
    [editor],
  );

  const openFile = async (file: File) => {
    setNotice("Opening…");
    try {
      const data = await file.arrayBuffer();
      const isPdf = /\.pdf$/i.test(file.name);
      if (!isPdf && !/\.docx$/i.test(file.name)) {
        throw new Error("Choose a PDF or a .docx file. For an old .doc, save it as .docx in Word first.");
      }
      const result = isPdf ? await importPdf(data) : await importDocx(data);
      replaceDocument(file.name.replace(/\.(pdf|docx)$/i, ""), result.settings, result.content);
      setOriginal(isPdf ? data : null);
      setNotice(
        isPdf
          ? "PDF opened as editable text. Compare it with the original on the right: pictures and complex layouts may need fixing."
          : "",
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That file could not be opened.");
    }
  };

  const addPicture = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      // Shrink big photos so they fit in browser storage.
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 800 / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
        const src = canvas.toDataURL(file.type === "image/png" ? "image/png" : "image/jpeg", 0.9);
        editor?.chain().focus().insertContent({ type: "image", attrs: { src, width: 120 } }).run();
      };
      img.onerror = () => setNotice("That picture could not be read.");
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const fileName = name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "CV";

  const actions: Actions = {
    newFrom: (id) => {
      const t = TEMPLATES.find((x) => x.id === id)!;
      replaceDocument("My CV", t.settings, t.content);
      setOriginal(null);
      setNotice("New CV started. Press Undo to bring back the last one.");
    },
    open: () => fileInput.current?.click(),
    saveDocx: async () => {
      if (editor) download(await exportDocx(editor.getJSON(), settings), `${fileName}.docx`);
    },
    savePdf: () => window.print(),
    picture: () => pictureInput.current?.click(),
    find: () => setFinding(true),
    link: () => setLinkUrl(editor?.getAttributes("link").href ?? ""),
    painter: () => setPainter(painter ? null : { marks: editor!.state.selection.$from.marks() }),
  };

  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const run = {
        s: () => actionsRef.current.saveDocx(),
        o: () => actionsRef.current.open(),
        f: () => actionsRef.current.find(),
        h: () => actionsRef.current.find(),
        k: () => actionsRef.current.link(),
      }[e.key.toLowerCase()];
      if (!run) return;
      e.preventDefault();
      void run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The browser uses the page title as the PDF's file name.
  useEffect(() => {
    document.title = fileName;
  }, [fileName]);

  const words = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e?.state.doc.textBetween(0, e.state.doc.content.size, " ", " ").split(/\s+/).filter(Boolean).length ?? 0,
  });

  if (!editor) return null;

  const applyLink = () => {
    let url = linkUrl!.trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!url) chain.unsetLink().run();
    else {
      if (/^[^\s@/]+@[^\s@/]+$/.test(url)) url = `mailto:${url}`;
      else if (!/^[a-z]+:/i.test(url)) url = `https://${url}`;
      if (editor.state.selection.empty && !editor.isActive("link")) {
        chain.insertContent({ type: "text", text: linkUrl!.trim(), marks: [{ type: "link", attrs: { href: url } }] }).run();
      } else chain.setLink({ href: url }).run();
    }
    setLinkUrl(null);
  };

  const m = settings.margins;
  const pageStyle = {
    "--page-w": `${paper.w}mm`,
    "--page-h": `${paper.h}mm`,
    "--gap": `${PAGE_GAP}px`,
    "--mt": `${m.top}mm`,
    "--mr": `${m.right}mm`,
    "--mb": `${m.bottom}mm`,
    "--ml": `${m.left}mm`,
    "--font": fontStack(settings.font),
    "--size": `${settings.size}pt`,
    "--accent": settings.accent,
    zoom,
    height: `calc(${pages} * var(--page-h) + ${(pages - 1) * PAGE_GAP}px)`,
  } as CSSProperties;

  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const file = e.dataTransfer.files[0];
        if (!file) return;
        e.preventDefault();
        if (file.type.startsWith("image/")) addPicture(file);
        else void openFile(file);
      }}
    >
      <style>{`@page { size: ${paper.w}mm ${paper.h}mm; margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm; }`}</style>

      <div className="titlebar">
        <span className="logo">File Editor</span>
        <input className="docname" aria-label="Document name" value={name} onChange={(e) => setName(e.target.value)} />
        <span className="status">{status}</span>
        <button type="button" className="primary" onClick={actions.open}>Open PDF / Word</button>
        <button type="button" className="primary" onClick={actions.savePdf}>Save PDF</button>
        <button type="button" className="primary" onClick={actions.saveDocx}>Save Word</button>
      </div>

      <Ribbon
        editor={editor}
        settings={settings}
        onSettings={setSettings}
        actions={actions}
        painting={!!painter}
        spellcheck={spellcheck}
        onSpellcheck={setSpellcheck}
      />

      {notice && (
        <div className="notice" role="status">
          {notice}
          <button type="button" onClick={() => setNotice("")}>✕</button>
        </div>
      )}

      <div className="workspace">
        <main className={painter ? "scroller painting" : "scroller"}>
          <div className="pages" style={pageStyle}>
            {Array.from({ length: pages }, (_, i) => (
              <div key={i} className="sheet" style={{ top: `calc(${i} * (var(--page-h) + var(--gap)))` }} />
            ))}
            <EditorContent editor={editor} />
          </div>
        </main>
        {original && <OriginalPane data={original} onClose={() => setOriginal(null)} />}
        {finding && <FindBar editor={editor} onClose={() => setFinding(false)} />}
      </div>

      <footer className="statusbar">
        <span>Pages: {pages}</span>
        <span>Words: {words}</span>
        <span className="privacy">Your CV stays on this computer</span>
        <label>
          Zoom
          <input type="range" min={50} max={200} step={10} value={zoom * 100} onChange={(e) => setZoom(Number(e.target.value) / 100)} />
          {Math.round(zoom * 100)}%
        </label>
      </footer>

      {linkUrl !== null && (
        <form className="dialog" onSubmit={(e) => (e.preventDefault(), applyLink())}>
          <label>
            Web address or email
            <input autoFocus value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="linkedin.com/in/you" />
          </label>
          <button type="submit">OK</button>
          <button type="button" onClick={() => setLinkUrl(null)}>Cancel</button>
        </form>
      )}

      <input
        ref={fileInput}
        type="file"
        accept=".pdf,.docx"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void openFile(file);
        }}
      />
      <input
        ref={pictureInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) addPicture(file);
        }}
      />
    </div>
  );
}
