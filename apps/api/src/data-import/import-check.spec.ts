import { autoMapping } from "./import-fields";
import { checkRows, money, parseDay, restoreLeadingZero } from "./import-check";
import { parseSheet } from "../product-import/product-import-parse";
import { nextSupplierCode } from "./data-import.service";

describe("autoMapping", () => {
  it("matches the headers other systems use", () => {
    expect(
      autoMapping("customers", [
        "Customer Name",
        "Mobile",
        "E-mail",
        "Allergies",
        "Credit Limit",
        "Outstanding",
        "Loyalty Points",
      ]),
    ).toEqual({
      name: "Customer Name",
      phone: "Mobile",
      email: "E-mail",
      address: null,
      notes: "Allergies",
      owes: "Outstanding",
      owedSince: null,
      points: "Loyalty Points",
      creditLimit: "Credit Limit",
    });
  });
});

describe("checkRows", () => {
  const mapping = autoMapping("customers", [
    "Name",
    "Phone",
    "Email",
    "Credit limit",
  ]);

  it("says what needs a fix, row by row, counting the header as row 1", () => {
    const rows = checkRows(
      "customers",
      [
        {
          Name: "Mrs. K. Wijesinghe",
          Phone: "0771 23 456",
          Email: "",
          "Credit limit": "",
        },
        {
          Name: "S. Perera",
          Phone: "",
          Email: "s.perera@gmail",
          "Credit limit": "",
        },
        { Name: "", Phone: "0771234567", Email: "", "Credit limit": "" },
        { Name: "R. Silva", Phone: "", Email: "", "Credit limit": "lots" },
      ],
      mapping,
      [],
    );
    expect(
      rows.flatMap((r) => r.problems.map((p) => [p.row, p.column, p.problem])),
    ).toEqual([
      [
        2,
        "Phone",
        "9 digits; Sri Lankan phone numbers have 10, like 077 345 6789.",
      ],
      [3, "Email", "Not a complete email address"],
      [4, "Name", "Every row needs a name"],
      [5, "Credit limit", "Not an amount of money"],
    ]);
  });

  it("finds duplicates in the file and against saved records", () => {
    const rows = checkRows(
      "customers",
      [
        {
          Name: "A. Silva",
          Phone: "077 111 2222",
          Email: "",
          "Credit limit": "",
        },
        {
          Name: "A. M. Silva",
          Phone: "0771112222",
          Email: "",
          "Credit limit": "",
        },
        {
          Name: "Nimal",
          Phone: "+94 71 333 4444",
          Email: "",
          "Credit limit": "",
        },
      ],
      mapping,
      [{ id: "c-1", name: "Nimal Perera", phone: "071 333 4444" }],
    );
    expect(rows.map((r) => r.duplicate?.problem ?? null)).toEqual([
      null,
      "Same phone as row 2",
      "Same phone as Nimal Perera, already saved",
    ]);
    expect(rows[2].duplicate?.duplicateOf).toEqual({
      existingId: "c-1",
      label: "Nimal Perera",
    });
  });

  it("reads supplier terms and codes", () => {
    const supplierMap = autoMapping("suppliers", ["Supplier", "Code", "Terms"]);
    const rows = checkRows(
      "suppliers",
      [
        { Supplier: "Hemas", Code: "HEM", Terms: "45 days" },
        { Supplier: "Emerchemie", Code: "hem", Terms: "400" },
      ],
      supplierMap,
      [],
    );
    expect(rows[0].values).toEqual(
      expect.objectContaining({ code: "HEM", paymentTermsDays: 45 }),
    );
    expect(rows[1].problems[0].problem).toBe("Use whole days from 0 to 365");
  });
});

describe("helpers", () => {
  it("reads money the way exports write it", () => {
    expect(money("LKR 12,400.50")).toBe(12400.5);
    expect(money("Rs. 1,000")).toBe(1000);
    expect(money("12.345")).toBeNull();
  });

  it("reads opening dates day first", () => {
    expect(parseDay("30/11/2026")?.toISOString()).toBe(
      "2026-11-30T00:00:00.000Z",
    );
    expect(parseDay("2026-11-30")?.toISOString()).toBe(
      "2026-11-30T00:00:00.000Z",
    );
    expect(parseDay("31/02/2026")).toBeNull();
    expect(parseDay("soon")).toBeNull();
  });

  it("keeps the leading 0 on phone numbers", () => {
    const csv = Buffer.from("Name,Phone\nNimal,0712345678\n");
    const sheet = parseSheet(csv, "customers.csv", { csvAsText: true });
    expect(sheet.rows[0]?.Phone).toBe("0712345678");
    expect(restoreLeadingZero("712345678")).toBe("0712345678");
    expect(restoreLeadingZero("0712345678")).toBe("0712345678");
    expect(restoreLeadingZero("71234")).toBe("71234");
  });

  it("makes the next free supplier code", () => {
    expect(nextSupplierCode(new Set(["sup-0001", "sup-0002"]))).toBe(
      "SUP-0003",
    );
  });
});
