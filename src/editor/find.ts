import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";

export interface Match {
  from: number;
  to: number;
}

interface FindState {
  query: string;
  matchCase: boolean;
  index: number;
  matches: Match[];
}

const key = new PluginKey<FindState>("find");

export function findMatches(doc: PMNode, query: string, matchCase: boolean): Match[] {
  const out: Match[] = [];
  if (!query) return out;
  const fold = (s: string) => (matchCase ? s : s.toLowerCase());
  const needle = fold(query);
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // A placeholder character keeps positions right around pictures and line breaks.
    const text = fold(node.textBetween(0, node.content.size, undefined, "\ufffc"));
    for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) {
      out.push({ from: pos + 1 + i, to: pos + 1 + i + needle.length });
    }
    return false;
  });
  return out;
}

export const Find = Extension.create({
  name: "find",
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key,
        state: {
          init: () => ({ query: "", matchCase: false, index: 0, matches: [] }),
          apply(tr, value) {
            const change = tr.getMeta(key) as Partial<FindState> | undefined;
            if (!change && !tr.docChanged) return value;
            const next = { ...value, ...change };
            next.matches = findMatches(tr.doc, next.query, next.matchCase);
            next.index = next.matches.length
              ? ((next.index % next.matches.length) + next.matches.length) % next.matches.length
              : 0;
            return next;
          },
        },
        props: {
          decorations(state) {
            const s = key.getState(state)!;
            return DecorationSet.create(
              state.doc,
              s.matches.map((m, i) =>
                Decoration.inline(m.from, m.to, { class: i === s.index ? "find-hit current" : "find-hit" }),
              ),
            );
          },
        },
      }),
    ];
  },
});

export const findState = (editor: Editor) => key.getState(editor.state)!;

export function setFind(editor: Editor, change: Partial<Pick<FindState, "query" | "matchCase" | "index">>) {
  editor.view.dispatch(editor.state.tr.setMeta(key, change));
  const s = findState(editor);
  const hit = s.matches[s.index];
  if (!hit) return;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, hit.from, hit.to)));
  editor.view.dom.querySelector(".find-hit.current")?.scrollIntoView({ block: "center" });
}

export function replaceCurrent(editor: Editor, replacement: string) {
  const s = findState(editor);
  const hit = s.matches[s.index];
  if (hit) editor.view.dispatch(editor.state.tr.insertText(replacement, hit.from, hit.to));
}

export function replaceAll(editor: Editor, replacement: string): number {
  const { matches } = findState(editor);
  const tr = editor.state.tr;
  // Back to front so earlier positions stay valid.
  for (let i = matches.length - 1; i >= 0; i--) tr.insertText(replacement, matches[i].from, matches[i].to);
  if (matches.length) editor.view.dispatch(tr);
  return matches.length;
}
