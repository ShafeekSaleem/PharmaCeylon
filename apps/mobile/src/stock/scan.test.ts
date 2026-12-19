import { barcodeSearchText } from "./scan";

const GS = String.fromCharCode(29);

describe("barcodeSearchText (phone plan Phase 3, barcode scan)", () => {
  it("searches a retail barcode as it is", () => {
    expect(barcodeSearchText("4792024010236")).toBe("4792024010236");
    expect(barcodeSearchText(" 12345670 ")).toBe("12345670");
  });

  it("finds the box's EAN-13 in a GS1 DataMatrix", () => {
    expect(barcodeSearchText(`]d20104792024010236${GS}10ABC123${GS}17271231`)).toBe(
      "4792024010236",
    );
    expect(barcodeSearchText("0114792024010233" + "17271231")).toBe("14792024010233");
  });

  it("keeps the first field of other codes, printable only", () => {
    expect(barcodeSearchText(`ABC-123${GS}rest`)).toBe("ABC-123");
  });

  it("ignores empty and oversized reads", () => {
    expect(barcodeSearchText("")).toBeNull();
    expect(barcodeSearchText(null)).toBeNull();
    expect(barcodeSearchText("x".repeat(65))).toBeNull();
  });
});
