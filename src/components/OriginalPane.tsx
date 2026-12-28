import { useEffect, useRef } from "react";
import { renderPdf } from "../io/pdfImport";

/** The PDF exactly as it was, to compare with while fixing up the editable copy. */
export default function OriginalPane({ data, onClose }: { data: ArrayBuffer; onClose: () => void }) {
  const pages = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pages.current) void renderPdf(data, pages.current, 340);
  }, [data]);
  return (
    <aside className="original">
      <div className="original-title">
        <strong>Original PDF</strong>
        <button type="button" onClick={onClose}>✕ Hide</button>
      </div>
      <div ref={pages} />
    </aside>
  );
}
