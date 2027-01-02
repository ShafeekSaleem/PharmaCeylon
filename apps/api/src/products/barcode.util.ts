import { Prisma } from "@prisma/client";

/** Longest code `product_barcode.code` holds. */
export const BARCODE_MAX_LENGTH = 64;
/** Codes made in the app start with 20, which GS1 keeps for use inside a business. */
export const OWN_CODE_PREFIX = "20";

/** A code as it is stored and compared: no spaces, nothing a scanner can't print. Null if empty. */
export function normalizeBarcode(raw: string | null | undefined): string | null {
  const code = (raw ?? "").replace(/\s+/g, "");
  return code ? code : null;
}

/**
 * Every spelling of the same code. A 12-digit UPC-A and the 13-digit EAN with a leading zero are
 * one barcode: which one arrives depends on how the scanner is set up.
 */
export function barcodeVariants(raw: string | null | undefined): string[] {
  const code = normalizeBarcode(raw);
  if (!code) return [];
  if (/^\d{12}$/.test(code)) return [code, `0${code}`];
  if (/^0\d{12}$/.test(code)) return [code, code.slice(1)];
  return [code];
}

/**
 * The main code to send a counter: the product's own, or null while it only shows a code another
 * product owns. A scan must find the owner, never the product that lost the clash.
 */
export function ownedBarcode(product: {
  barcode: string | null; barcodes?: ReadonlyArray<{ code: string; quantity: number }>;
}): string | null {
  const shown = barcodeVariants(product.barcode);
  return (product.barcodes ?? []).find((row) => row.quantity === 1 && shown.includes(row.code))?.code ?? null;
}

/** The EAN-13 check digit for the first 12 digits. */
export function ean13CheckDigit(first12: string): number {
  if (!/^\d{12}$/.test(first12)) throw new Error("EAN-13 needs 12 digits");
  const sum = [...first12].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10;
}

/** The nth code made in the app: 20, ten digits of serial, and the check digit. */
export function ownCode(serial: number): string {
  if (!Number.isSafeInteger(serial) || serial < 1 || serial > 9_999_999_999) {
    throw new Error("No codes left to make");
  }
  const body = `${OWN_CODE_PREFIX}${String(serial).padStart(10, "0")}`;
  return `${body}${ean13CheckDigit(body)}`;
}

/** The serial inside a code `ownCode` made, or null for any other code. */
export function ownCodeSerial(code: string): number | null {
  return /^20\d{11}$/.test(code) && Number(code[12]) === ean13CheckDigit(code.slice(0, 12))
    ? Number(code.slice(2, 12))
    : null;
}

/** A product search clause: the code is one of the product's barcodes. */
export function hasBarcode(tenantId: string, raw: string): Prisma.ProductWhereInput {
  const codes = barcodeVariants(raw);
  return {
    OR: [
      { barcodes: { some: { tenantId, code: { in: codes } } } },
      // A clash the owner hasn't settled: the product still shows the code another one owns.
      { barcode: { in: codes } },
    ],
  };
}
