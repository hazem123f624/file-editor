import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

export const PAGE_GAP = 24; // px of grey between two sheets

export interface PageGeometry {
  pageHeight: number; // px
  top: number;
  bottom: number;
}

export interface Unit {
  height: number; // natural height, without any push
  top: number; // natural offset from the start of the content
  isBreak?: boolean;
  keepWithNext?: boolean;
}

/** Works out how far each block must be pushed down so it starts on a fresh page. */
export function layoutPages(units: Unit[], g: PageGeometry): { pushes: number[]; pages: number } {
  const content = g.pageHeight - g.top - g.bottom;
  const stride = g.pageHeight + PAGE_GAP;
  const pushes = units.map(() => 0);
  let shift = 0;
  let page = 0;
  let forced = false;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    let top = u.top + shift;
    while (top >= (page + 1) * stride - 0.5) page++;
    const start = page * stride;
    let needed = u.height;
    if (u.keepWithNext && units[i + 1]) needed += units[i + 1].height;
    // Either it does not fit in what is left, or it starts down in the bottom margin.
    const overflows = (top + needed > start + content + 0.5 && needed <= content) || top >= start + content;

    if ((forced || overflows) && top > start + 0.5) {
      const next = (page + 1) * stride;
      pushes[i] = next - top;
      shift += pushes[i];
      top = next;
      page++;
    }
    forced = !!u.isBreak;
    while (top + u.height > page * stride + content + g.bottom) page++;
  }
  return { pushes, pages: page + 1 };
}

interface State {
  deco: DecorationSet;
}

const key = new PluginKey<State>("pagination");

/** The blocks a page may break between: paragraphs, headings, tables, list items. */
function breakableBlocks(view: EditorView) {
  const out: { from: number; to: number; type: string }[] = [];
  view.state.doc.forEach((node, offset) => {
    if (node.type.name === "bulletList" || node.type.name === "orderedList") {
      node.forEach((item, inner) => {
        const from = offset + 1 + inner;
        out.push({ from, to: from + item.nodeSize, type: item.type.name });
      });
    } else out.push({ from: offset, to: offset + node.nodeSize, type: node.type.name });
  });
  return out;
}

export const Pagination = Extension.create<{
  geometry: () => PageGeometry;
  onPages: (n: number) => void;
}>({
  name: "pagination",
  addOptions: () => ({ geometry: () => ({ pageHeight: 1122, top: 68, bottom: 68 }), onPages: () => {} }),

  addProseMirrorPlugins() {
    const options = this.options;
    return [
      new Plugin<State>({
        key,
        state: {
          init: () => ({ deco: DecorationSet.empty }),
          apply(tr, value) {
            const next = tr.getMeta(key) as State | undefined;
            return next ?? { deco: value.deco.map(tr.mapping, tr.doc) };
          },
        },
        props: { decorations: (state) => key.getState(state)!.deco },
        view(view) {
          let frame = 0;

          const measure = () => {
            frame = 0;
            if (view.isDestroyed) return;
            const root = view.dom as HTMLElement;
            const box = root.getBoundingClientRect();
            const scale = root.offsetWidth ? box.width / root.offsetWidth : 1;
            const origin = box.top + parseFloat(getComputedStyle(root).paddingTop) * scale;
            const blocks = breakableBlocks(view);
            let pushed = 0;

            const found = blocks.map((b) => {
              const el = view.nodeDOM(b.from) as HTMLElement | null;
              if (!el?.getBoundingClientRect) return { height: 0, top: 0 };
              const rect = el.getBoundingClientRect();
              const own = parseFloat(el.style.getPropertyValue("--push")) || 0;
              const unit = {
                height: rect.height / scale - own,
                top: (rect.top - origin) / scale - pushed,
                isBreak: b.type === "pageBreak",
                keepWithNext: b.type === "heading",
              };
              pushed += own;
              return unit;
            });

            const { pushes, pages } = layoutPages(found, options.geometry());
            options.onPages(pages);
            const wanted = blocks.flatMap((b, i) => (pushes[i] > 0 ? [{ ...b, push: Math.round(pushes[i]) }] : []));
            // Compare with what is on the page: replacing the document drops decorations.
            const shown = key.getState(view.state)!.deco.find();
            const same =
              shown.length === wanted.length &&
              wanted.every((w) => shown.some((d) => d.from === w.from && d.to === w.to && d.spec.push === w.push));
            if (same) return;
            const decorations = wanted.map((w) =>
              Decoration.node(w.from, w.to, { "data-page-start": "", style: `--push: ${w.push}px` }, { push: w.push }),
            );
            view.dispatch(
              view.state.tr
                .setMeta(key, { deco: DecorationSet.create(view.state.doc, decorations) })
                .setMeta("addToHistory", false),
            );
          };

          const schedule = () => {
            if (!frame) frame = requestAnimationFrame(measure);
          };
          const resize = new ResizeObserver(schedule);
          resize.observe(view.dom);
          view.dom.addEventListener("load", schedule, true); // pictures
          void document.fonts?.ready.then(schedule);
          schedule();

          return {
            update: schedule,
            destroy() {
              cancelAnimationFrame(frame);
              resize.disconnect();
              view.dom.removeEventListener("load", schedule, true);
            },
          };
        },
      }),
    ];
  },
});
