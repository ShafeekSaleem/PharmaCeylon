import type { StockRequestView } from "@pharmaceylon/shared";
import { type Language, setCurrentLanguage } from "../i18n/words";
import { askedText, askQtyProblem } from "./ask";
import { emptyStockText, pageRangeText, unitWord } from "./presentation";

/** Runs `check` with the phone set to `language`, then back to English. */
function inLanguage(language: Language, check: () => void) {
  setCurrentLanguage(language);
  try {
    check();
  } finally {
    setCurrentLanguage("en");
  }
}

const request = {
  id: "r1",
  status: "open",
  qty: 20,
  requestedAt: "2026-12-16T04:30:00.000Z",
  product: { id: "p1", sku: "AMX500", name: "Amoxicillin 500 mg" },
  fromBranch: { id: "kandy", name: "Kandy" },
  toBranch: { id: "colombo", name: "Colombo" },
} as StockRequestView;

describe("stock words in Sinhala and Tamil (phone plan Phase 4 item 1)", () => {
  it("translates the phone's words and keeps names, numbers and saved units", () => {
    inLanguage("ta", () => {
      expect(unitWord(null, 3)).toBe("அலகுகள்");
      expect(unitWord("tablet", 3)).toBe("tablets");
      expect(pageRangeText(0, 30, 1284)).toBe("1,284 இல் 1–30");
      expect(askQtyProblem("")).toBe("அலகுகளை முழு எண்ணாக உள்ளிடவும்.");
    });
    inLanguage("si", () => {
      expect(emptyStockText("all", "amox")).toBe("“amox” ට ගැළපෙන නිෂ්පාදන නැත.");
      expect(askedText(request, null)).toContain("16 දෙසැ");
      expect(askedText(request, null)).toContain("Kandy");
    });
    expect(askedText(request, null)).toBe(
      "You asked Kandy for 20 units on 16 Dec. Waiting for them to send it.",
    );
  });
});
