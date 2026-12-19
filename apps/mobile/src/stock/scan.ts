/**
 * Phone plan Phase 3 item 7: turning what the camera read into a Stock search. Medicine boxes
 * carry an EAN-13 barcode or a GS1 DataMatrix whose GTIN starts after "01". The Stock search
 * already matches a product's barcode, so the scan only has to find the number to search for.
 */

/** Group separator (FNC1) that GS1 codes use between fields. */
const GS = String.fromCharCode(29);

/** The barcode kinds read: retail barcodes and the GS1 DataMatrix on medicine packs. */
export const SCANNED_BARCODE_TYPES = [
  "ean13",
  "ean8",
  "upc_a",
  "upc_e",
  "code128",
  "code39",
  "datamatrix",
  "qr",
] as const;

/** The text to search Stock with, or null when the read holds nothing usable. */
export function barcodeSearchText(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  // A symbology prefix ("]d2", "]C1", "]Q3") and leading separators carry no data.
  let text = raw.replace(/^\][A-Za-z]\d/, "").replace(new RegExp(`^${GS}+`), "");
  text = text.trim();
  // GS1: application identifier 01 is the 14-digit GTIN. A GTIN-14 with a leading 0 is the
  // EAN-13 printed on the box, which is what products are saved with.
  const gtin = /^01(\d{14})/.exec(text);
  if (gtin) return gtin[1].startsWith("0") ? gtin[1].slice(1) : gtin[1];
  text = text.split(GS)[0];
  // Only printable characters, and no more than the search takes.
  text = text.replace(/[^\x20-\x7E]/g, "").trim();
  if (!text || text.length > 64) return null;
  return text;
}
