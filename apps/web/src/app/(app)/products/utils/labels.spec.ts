import type { LabelProduct } from "../types";
import { barcodeBars, eanCheckDigit } from "./barcode-bars";
import { DEFAULT_SETUP, loadSetup, moduleWidth, ROLL_SIZES, saveSetup, SHEET_SIZES, startingCount } from "./labels";
import { labelDocument } from "./print-labels";

const product = (over: Partial<LabelProduct> = {}) =>
  ({ id: "p1", name: "Cotton wool 100 g", barcode: "2000000000015", ownCode: true, qtyOnHand: 48, sellingPrice: "240", expiry: null, ...over }) as LabelProduct;

/** The bars as 1s and 0s, to compare with a symbol known to be right. */
const bits = (code: string) => {
  const drawn = barcodeBars(code)!;
  const line = Array.from({ length: drawn.modules }, () => "0");
  for (const bar of drawn.bars) for (let i = 0; i < bar.width; i += 1) line[bar.x + i] = "1";
  return line.join("");
};

describe("bars", () => {
  it("draws shop codes as EAN", () => {
    expect(eanCheckDigit("400638133393")).toBe(1);
    // The worked example everyone uses for EAN-13.
    expect(bits("4006381333931")).toBe(
      "10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101",
    );
    expect(barcodeBars("96385074")).toMatchObject({ kind: "ean8", modules: 67 });
    expect(bits("036000291452")).toBe(bits("0036000291452"));
  });

  it("draws anything else as Code 128, and says when it can't", () => {
    expect(barcodeBars("4006381333932")?.kind).toBe("code128");
    expect(barcodeBars("PCL-12a/7")?.kind).toBe("code128");
    expect(barcodeBars("caf\u00e9")).toBeNull();
  });
});

describe("label sizes", () => {
  it("uses whole printer dots, and refuses a code too long for the label", () => {
    expect(moduleWidth("2000000000015", 38)).toBe(0.25);
    expect(moduleWidth("A-VERY-LONG-CODE-THAT-NO-SMALL-LABEL-CAN-HOLD", 38)).toBeNull();
  });

  it("fits every sheet on A4", () => {
    for (const { width, height, sheet } of SHEET_SIZES) {
      expect(sheet!.left + sheet!.columns * width + (sheet!.columns - 1) * sheet!.gapX).toBeLessThanOrEqual(210);
      expect(sheet!.top + sheet!.rows * height + (sheet!.rows - 1) * sheet!.gapY).toBeLessThanOrEqual(297);
    }
  });

  it("starts with one for each pack that has no code of its own", () => {
    expect(startingCount(product())).toBe(48);
    expect(startingCount(product({ ownCode: false }))).toBe(1);
    expect(startingCount(product({ qtyOnHand: 0 }))).toBe(1);
  });

  it("remembers the last choice, and survives a saved one that no longer exists", () => {
    window.localStorage.clear();
    expect(loadSetup()).toEqual(DEFAULT_SETUP);
    saveSetup({ on: "sheet", size: "a4-24", parts: ["name"] });
    expect(loadSetup()).toEqual({ on: "sheet", size: "a4-24", parts: ["name"] });
    saveSetup({ on: "sheet", size: "gone", parts: [] });
    expect(loadSetup()).toEqual({ on: "sheet", size: "a4-65", parts: DEFAULT_SETUP.parts });
  });
});

describe("what goes to the printer", () => {
  const job = { parts: ["name", "price", "barcode"] as const, pharmacyName: "Kandy" };
  const pages = (html: string) => html.split('class="page"').length - 1;

  it("prints one page for each label on a roll, the size of the label", () => {
    const html = labelDocument({ ...job, size: ROLL_SIZES[0]!, rows: [{ product: product(), count: 3 }] });
    expect(html).toContain("size: 38mm 25mm");
    expect(pages(html)).toBe(3);
    expect(html).toContain("2000000000015");
  });

  it("fills a sheet from the first free sticker", () => {
    const html = labelDocument({ ...job, size: SHEET_SIZES[2]!, rows: [{ product: product(), count: 3 }], skip: 22 });
    expect(pages(html)).toBe(2);
    expect(html).toContain("size: A4");
  });

  it("can't be broken by a product's name", () => {
    const html = labelDocument({ ...job, size: ROLL_SIZES[0]!, rows: [{ product: product({ name: "<img src=x onerror=alert(1)>" }), count: 1 }] });
    expect(html).not.toContain("<img");
  });
});
