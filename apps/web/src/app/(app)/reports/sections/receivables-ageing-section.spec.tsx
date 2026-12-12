import { render, screen, waitFor } from "@testing-library/react";
import type { ReceivablesAgeingReport } from "@pharmaceylon/shared";
import { fetchReceivablesAgeing } from "../lib/fetchers";
import { ReceivablesAgeingSection } from "./receivables-ageing-section";

jest.mock("../lib/fetchers", () => ({ fetchReceivablesAgeing: jest.fn() }));
const fetchReport = fetchReceivablesAgeing as jest.MockedFunction<typeof fetchReceivablesAgeing>;

const REPORT: ReceivablesAgeingReport = {
  asOf: "2026-12-12T09:00:00.000Z",
  total: "16250.00",
  customerCount: 2,
  ages: { d0_30: "6000.00", d31_60: "4000.00", d61_90: "2000.00", d90_plus: "4250.00" },
  customers: [
    {
      customerId: "c2",
      fullName: "Ruwan Jayasinghe",
      phone: "0771112223",
      owes: "12000.00",
      creditLimit: "10000.00",
      oldestSoldAt: "2026-08-01T04:00:00.000Z",
      unpaidSales: 3,
      ages: { d0_30: "6000.00", d31_60: "0.00", d61_90: "2000.00", d90_plus: "4000.00" },
    },
    {
      customerId: "c1",
      fullName: "Gayani Silva",
      phone: null,
      owes: "4250.00",
      creditLimit: null,
      oldestSoldAt: "2026-08-20T04:00:00.000Z",
      unpaidSales: 2,
      ages: { d0_30: "0.00", d31_60: "4000.00", d61_90: "0.00", d90_plus: "250.00" },
    },
  ],
};

beforeEach(() => fetchReport.mockReset());

it("shows the total owed, the age bands and the customers who owe most first", async () => {
  fetchReport.mockResolvedValue(REPORT);
  const onExport = jest.fn();
  render(<ReceivablesAgeingSection onExportData={onExport} />);

  expect(await screen.findByText("LKR 16,250.00")).toBeInTheDocument();
  expect(screen.getByText("1 over their limit")).toBeInTheDocument();
  expect(screen.getByText("LKR 6,250.00")).toBeInTheDocument();
  const names = screen.getAllByRole("link").map((a) => a.textContent);
  expect(names).toEqual(["Ruwan Jayasinghe", "Gayani Silva"]);
  expect(screen.getByRole("link", { name: "Ruwan Jayasinghe" })).toHaveAttribute("href", "/customers/c2");

  await waitFor(() =>
    expect(onExport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filename: "owed-on-credit-2026-12-12.csv",
        rows: expect.arrayContaining([["Gayani Silva", "", "0.00", "4000.00", "0.00", "250.00", "4250.00", "", "2026-08-20"]]),
      }),
    ),
  );
});

it("says so when nobody owes anything", async () => {
  fetchReport.mockResolvedValue({ ...REPORT, total: "0.00", customerCount: 0, customers: [], ages: { d0_30: "0.00", d31_60: "0.00", d61_90: "0.00", d90_plus: "0.00" } });
  render(<ReceivablesAgeingSection onExportData={jest.fn()} />);
  expect(await screen.findByText("No customer owes anything on credit.")).toBeInTheDocument();
});

it("shows the error when the report doesn't load", async () => {
  fetchReport.mockRejectedValue(new Error("Forbidden"));
  render(<ReceivablesAgeingSection onExportData={jest.fn()} />);
  expect(await screen.findByText("Forbidden")).toBeInTheDocument();
});
