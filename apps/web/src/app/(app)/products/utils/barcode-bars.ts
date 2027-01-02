/**
 * A barcode as bars, for labels. EAN-13 and EAN-8 for shop codes, Code 128 for anything else a
 * product may carry. Widths are in modules, the narrowest bar; the label decides how wide one is.
 */
export type BarcodeBars = {
  kind: "ean13" | "ean8" | "code128";
  /** Modules across, without the blank margin a scanner needs on each side. */
  modules: number;
  bars: Array<{ x: number; width: number }>;
};

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((code) => [...code].map((bit) => (bit === "0" ? "1" : "0")).join(""));
const G = R.map((code) => [...code].reverse().join(""));
/** Which left-hand digits use the G set says the first digit, which has no bars of its own. */
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** Bar and space widths of the 103 values, then the three start codes. */
const CODE128 = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 " +
  "123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 " +
  "232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 " +
  "313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 " +
  "111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 " +
  "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 " +
  "114311 411113 411311 113141 114131 311141 411131 211412 211214 211232"
).split(" ");
const CODE128_STOP = "2331112";

/** The check digit of an EAN: the last digit, worked out from the ones before it. */
export function eanCheckDigit(body: string): number {
  const sum = [...body].reverse().reduce((total, digit, i) => total + Number(digit) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10;
}

function isEan(code: string, length: number): boolean {
  return /^\d+$/.test(code) && code.length === length && eanCheckDigit(code.slice(0, -1)) === Number(code.at(-1));
}

function fromBits(kind: BarcodeBars["kind"], bits: string): BarcodeBars {
  const bars: BarcodeBars["bars"] = [];
  for (let x = 0; x < bits.length; x += 1) {
    if (bits[x] !== "1") continue;
    const last = bars.at(-1);
    if (last && last.x + last.width === x) last.width += 1;
    else bars.push({ x, width: 1 });
  }
  return { kind, modules: bits.length, bars };
}

function ean13(code: string): BarcodeBars {
  const sets = FIRST[Number(code[0])]!;
  const left = [...code.slice(1, 7)].map((d, i) => (sets[i] === "L" ? L : G)[Number(d)]).join("");
  const right = [...code.slice(7)].map((d) => R[Number(d)]).join("");
  return fromBits("ean13", `101${left}01010${right}101`);
}

function ean8(code: string): BarcodeBars {
  const left = [...code.slice(0, 4)].map((d) => L[Number(d)]).join("");
  const right = [...code.slice(4)].map((d) => R[Number(d)]).join("");
  return fromBits("ean8", `101${left}01010${right}101`);
}

function code128(code: string): BarcodeBars {
  const pairs = /^\d+$/.test(code) && code.length % 2 === 0;
  const values = pairs ? code.match(/\d\d/g)!.map(Number) : [...code].map((c) => c.charCodeAt(0) - 32);
  const start = pairs ? 105 : 104;
  const check = values.reduce((sum, value, i) => sum + value * (i + 1), start) % 103;
  const widths = [start, ...values, check].map((value) => CODE128[value]).join("") + CODE128_STOP;
  let bits = "";
  [...widths].forEach((width, i) => {
    bits += (i % 2 === 0 ? "1" : "0").repeat(Number(width));
  });
  return fromBits("code128", bits);
}

/** Null for a code that no barcode here can carry, such as one with an accent in it. */
export function barcodeBars(raw: string): BarcodeBars | null {
  const code = raw.trim();
  if (isEan(code, 13)) return ean13(code);
  // A 12-digit UPC is the same bars as the EAN with a leading zero.
  if (isEan(code, 12)) return ean13(`0${code}`);
  if (isEan(code, 8)) return ean8(code);
  return /^[\x20-\x7e]+$/.test(code) ? code128(code) : null;
}
