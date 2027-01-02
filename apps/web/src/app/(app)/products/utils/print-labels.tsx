import { Fragment } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { LabelFace } from "../components/label-face";
import type { LabelProduct } from "../types";
import type { LabelPart, LabelSize } from "./labels";

export type LabelJob = {
  rows: Array<{ product: LabelProduct; count: number }>;
  size: LabelSize;
  parts: readonly LabelPart[];
  pharmacyName: string;
  /** Stickers already used. */
  skip?: number;
};

/** The pages to print, as one HTML document sized to the label or to A4. */
export function labelDocument({ rows, size, parts, pharmacyName, skip = 0 }: LabelJob): string {
  const host = document.createElement("div");
  const root = createRoot(host);
  // Each product is drawn once and repeated, so 500 of one label cost no more than one.
  flushSync(() =>
    root.render(
      <Fragment>
        {rows.map((row) => (
          <section key={row.product.id}>
            <LabelFace product={row.product} size={size} parts={parts} pharmacyName={pharmacyName} />
          </section>
        ))}
      </Fragment>,
    ),
  );
  const faces = [...host.children].map((el) => el.innerHTML);
  root.unmount();
  const all = rows.flatMap((row, i) => Array.from({ length: row.count }, () => faces[i]!));

  const { sheet } = size;
  const page = sheet ? "size: A4 portrait" : `size: ${size.width}mm ${size.height}mm`;
  const css =
    `@page { ${page}; margin: 0 } * { -webkit-print-color-adjust: exact; print-color-adjust: exact }` +
    " html, body { margin: 0; padding: 0; background: white }" +
    " .page { position: relative; overflow: hidden; break-after: page } .page:last-child { break-after: auto }" +
    (sheet
      ? " .page { width: 210mm; height: 296.5mm } .at { position: absolute }"
      : ` .page { width: ${size.width}mm; height: ${size.height}mm }`);

  let body: string;
  if (!sheet) body = all.map((face) => `<div class="page">${face}</div>`).join("");
  else {
    const perPage = sheet.columns * sheet.rows;
    const pages: string[] = [];
    all.forEach((face, i) => {
      const slot = i + skip;
      const at = slot % perPage;
      const left = sheet.left + (at % sheet.columns) * (size.width + sheet.gapX);
      const top = sheet.top + Math.floor(at / sheet.columns) * (size.height + sheet.gapY);
      const n = Math.floor(slot / perPage);
      pages[n] = `${pages[n] ?? ""}<div class="at" style="left:${left.toFixed(2)}mm;top:${top.toFixed(2)}mm">${face}</div>`;
    });
    body = pages.map((content) => `<div class="page">${content}</div>`).join("");
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title><style>${css}</style></head><body>${body}</body></html>`;
}

/** Opens the browser's print dialog on the labels alone. Resolves once the dialog has closed. */
export function printLabels(job: LabelJob): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
    frame.onload = () => {
      const view = frame.contentWindow;
      if (!view) {
        frame.remove();
        reject(new Error("The browser didn't open its print dialog. Try again."));
        return;
      }
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.removeEventListener("focus", finish);
        // Some browsers still read the page just after the dialog closes.
        window.setTimeout(() => frame.remove(), 1000);
        resolve();
      };
      view.addEventListener("afterprint", finish);
      view.focus();
      view.print();
      // Where afterprint never fires, coming back to the page means the dialog is gone.
      window.addEventListener("focus", finish);
    };
    frame.srcdoc = labelDocument(job);
    document.body.appendChild(frame);
  });
}
