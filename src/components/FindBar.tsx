import { useEditorState, type Editor } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { findState, replaceAll, replaceCurrent, setFind } from "../editor/find";

export default function FindBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [replacement, setReplacement] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const f = findState(e);
      return { query: f.query, matchCase: f.matchCase, index: f.index, count: f.matches.length };
    },
  });

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
    return () => {
      if (!editor.isDestroyed) setFind(editor, { query: "" });
    };
  }, [editor]);

  return (
    <div className="findbar" role="search" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div>
        <input
          ref={input}
          placeholder="Find"
          aria-label="Find"
          value={s.query}
          onChange={(e) => setFind(editor, { query: e.target.value, index: 0 })}
          onKeyDown={(e) => e.key === "Enter" && setFind(editor, { index: s.index + (e.shiftKey ? -1 : 1) })}
        />
        <span className="count">{s.count ? `${s.index + 1} of ${s.count}` : s.query ? "No results" : ""}</span>
        <button type="button" title="Previous" onClick={() => setFind(editor, { index: s.index - 1 })}>↑</button>
        <button type="button" title="Next" onClick={() => setFind(editor, { index: s.index + 1 })}>↓</button>
        <button type="button" title="Close" onClick={onClose}>✕</button>
      </div>
      <div>
        <input placeholder="Replace with" aria-label="Replace with" value={replacement} onChange={(e) => setReplacement(e.target.value)} />
        <button type="button" onClick={() => replaceCurrent(editor, replacement)}>Replace</button>
        <button type="button" onClick={() => replaceAll(editor, replacement)}>All</button>
      </div>
      <label>
        <input type="checkbox" checked={s.matchCase} onChange={(e) => setFind(editor, { matchCase: e.target.checked })} /> Match case
      </label>
    </div>
  );
}
