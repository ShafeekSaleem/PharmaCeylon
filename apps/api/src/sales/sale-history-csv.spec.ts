import { csvCell, salesHistoryCsv, type SaleExportRow } from "./sale-history-csv";

function row(overrides: Partial<SaleExportRow> = {}): SaleExportRow {
  return {
    invoiceNo: "INV-MAIN-12745",
    soldAt: "2026-12-21T18:20:00.000Z",
    branch: { name: "Colombo — Main" },
    channel: "desktop_online",
    register: { label: "Counter 2" },
    terminal: null,
    shift: { shiftNumber: "215" },
    sellerName: "Dinesh W.",
    customerName: "Nimali Perera",
    customerPhone: "0771234567",
    itemCount: 3,
    summary: "2× Amoxicillin 500mg, 1× Paracetamol",
    paymentMethods: ["cash", "card"],
    grandTotal: "1490.00",
    displayStatus: "part_refunded",
    ...overrides,
  };
}

describe("salesHistoryCsv", () => {
  it("writes one line per sale in the pharmacy's time zone", () => {
    const csv = salesHistoryCsv([row()], "Asia/Colombo", true);
    const [header, line] = csv.replace(/^\uFEFF/, "").trim().split("\r\n");
    expect(header).toBe(
      "Receipt,Date,Time,Branch,Counter,Shift,Sold by,Customer,Customer phone,Items,What was sold,Payment,Total,Status",
    );
    // 18:20 UTC is 23:50 in Colombo, the same day.
    expect(line).toBe(
      'INV-MAIN-12745,2026-12-21,23:50,Colombo — Main,Counter 2,215,Dinesh W.,Nimali Perera,0771234567,3,"2× Amoxicillin 500mg, 1× Paracetamol",Cash + Card,1490.00,Part refunded',
    );
  });

  it("leaves customer columns out for someone who may not see customers", () => {
    const csv = salesHistoryCsv([row()], "Asia/Colombo", false);
    expect(csv).not.toContain("Nimali");
    expect(csv).not.toContain("Customer");
  });

  it("names the channel when a sale has no counter", () => {
    const csv = salesHistoryCsv([row({ register: null, channel: "web_legacy" })], "Asia/Colombo", false);
    expect(csv).toContain(",Web,");
  });

  it("keeps formulas and quotes from running in a spreadsheet", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell('Say "hi", then')).toBe('"Say ""hi"", then"');
    expect(csvCell("-5", false)).toBe("-5");
    expect(csvCell(null)).toBe("");
    expect(csvCell("\n=1+1")).toBe(`"'\n=1+1"`);
    expect(csvCell("Panadol; 500mg")).toBe('"Panadol; 500mg"');
  });
});
