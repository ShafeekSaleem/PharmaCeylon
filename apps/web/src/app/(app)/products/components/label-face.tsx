import type { CSSProperties, ReactNode } from "react";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { formatMoney } from "@/lib/money";
import type { LabelProduct } from "../types";
import { barcodeBars } from "../utils/barcode-bars";
import { moduleWidth, type LabelPart, type LabelSize } from "../utils/labels";

const FONT = "Inter, Arial, Helvetica, sans-serif";

/**
 * One sticker. Everything is in millimetres through `mm`, so the preview and the paper are the
 * same drawing at two sizes. Black on white in both themes: it shows what comes out of the printer.
 */
export function LabelFace({
  product,
  size,
  parts,
  pharmacyName,
  mm = (n) => `${n}mm`,
}: {
  product: LabelProduct;
  size: Pick<LabelSize, "width" | "height">;
  parts: readonly LabelPart[];
  pharmacyName: string;
  mm?: (millimetres: number) => string;
}) {
  const scale = Math.min(size.width / 38, size.height / 25);
  const pad = 1.6 * scale;
  const has = (part: LabelPart) => parts.includes(part);
  const barMm = has("barcode") && product.barcode ? moduleWidth(product.barcode, size.width) : null;
  const bars = barMm && product.barcode ? barcodeBars(product.barcode) : null;

  const lines: Array<{ key: string; height: number; node: ReactNode }> = [];
  const text = (key: string, font: number, height: number, style: CSSProperties, children: ReactNode) =>
    lines.push({
      key,
      height: height * scale,
      node: (
        <div
          key={key}
          style={{
            width: "100%", overflow: "hidden", textAlign: "center", textOverflow: "ellipsis", whiteSpace: "nowrap",
            fontSize: mm(font * scale), lineHeight: mm(height * scale), ...style,
          }}
        >
          {children}
        </div>
      ),
    });
  if (has("pharmacy") && pharmacyName) text("pharmacy", 1.7, 2.2, { fontWeight: 400 }, pharmacyName);
  if (has("name")) text("name", 2, 2.6, { fontWeight: 600 }, product.name);
  if (has("price") && product.price) text("price", 2.75, 3.9, { fontWeight: 700 }, formatMoney(product.price));
  const above = lines.length;
  if (bars) text("code", 1.95, 2.7, { letterSpacing: mm(0.32 * scale), fontWeight: 400 }, product.barcode);
  if (has("expiry") && product.expiryDate) {
    text("expiry", 1.8, 2.4, { fontWeight: 400 }, `Expires ${formatDisplayDate(product.expiryDate)}`);
  }
  const room = size.height - pad * 2 - lines.reduce((sum, line) => sum + line.height, 0);
  const barHeight = Math.max(3, Math.min(room, 9.35 * scale));

  return (
    <div
      style={{
        boxSizing: "border-box", width: mm(size.width), height: mm(size.height), padding: `${mm(pad)} ${mm(pad * 1.2)}`,
        display: "flex", flexDirection: "column", alignItems: "center", overflow: "hidden",
        // A label with no barcode is a name and a price: centred, not stuck to the top.
        justifyContent: bars ? "flex-start" : "center",
        background: "white", color: "black", fontFamily: FONT, fontVariantNumeric: "tabular-nums",
      }}
    >
      {lines.slice(0, above).map((line) => line.node)}
      {bars && barMm ? (
        <svg
          width={mm(bars.modules * barMm)}
          height={mm(barHeight)}
          viewBox={`0 0 ${bars.modules} 10`}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          style={{ display: "block", flex: "0 0 auto", width: mm(bars.modules * barMm), height: mm(barHeight) }}
          aria-hidden
        >
          {bars.bars.map((bar) => (
            <rect key={bar.x} x={bar.x} y={0} width={bar.width} height={10} fill="black" />
          ))}
        </svg>
      ) : null}
      {lines.slice(above).map((line) => line.node)}
    </div>
  );
}
