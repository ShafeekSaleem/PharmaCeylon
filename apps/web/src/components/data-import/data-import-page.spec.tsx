import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { DataImportCheck } from "@pharmaceylon/shared";
import { DataImportPage } from "./data-import-page";

const mockApiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({
  apiJson: (...args: unknown[]) => mockApiJson(...args),
  apiFetch: jest.fn(),
}));

const check: DataImportCheck = {
  kind: "customers",
  fileName: "customers.xlsx",
  headers: ["Name", "Mobile"],
  fields: [
    { key: "name", label: "Name", required: true },
    { key: "phone", label: "Phone", required: false },
  ],
  mapping: { name: "Name", phone: "Mobile" },
  totalRows: 412,
  ready: 389,
  needFix: 17,
  duplicates: 6,
  issues: [
    {
      row: 14,
      name: "Mrs. K. Wijesinghe",
      column: "Phone",
      value: "0771 23 456",
      problem: "9 digits",
      kind: "fix",
    },
    {
      row: 88,
      name: "A. M. Silva",
      column: "Phone",
      value: "077 111 2222",
      problem: "Same phone as row 21",
      kind: "duplicate",
      duplicateOf: { row: 21, label: "row 21" },
    },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockApiJson.mockImplementation((url: string) => {
    if (url.endsWith("/check")) return Promise.resolve(check);
    if (url.endsWith("/save"))
      return Promise.resolve({
        importId: "imp-1",
        created: 389,
        merged: 0,
        skipped: 23,
      });
    return Promise.resolve([]);
  });
});

async function upload() {
  render(<DataImportPage kind="customers" />);
  const input = screen.getByLabelText("File to import");
  fireEvent.change(input, {
    target: { files: [new File(["x"], "customers.xlsx")] },
  });
  return screen.findByRole("region", { name: "Summary" });
}

it("checks the file and shows what needs a look before saving anything", async () => {
  const summary = await upload();
  expect(within(summary).getByText("389")).toBeInTheDocument();
  expect(within(summary).getByText("Need a fix")).toBeInTheDocument();
  const rows = screen.getByRole("region", { name: "Rows to look at" });
  expect(within(rows).getByText("9 digits")).toBeInTheDocument();
  expect(within(rows).getByText("Fix in file")).toBeInTheDocument();
  expect(within(rows).getByLabelText("What to do with row 88")).toHaveValue(
    "merge",
  );
  expect(mockApiJson).not.toHaveBeenCalledWith(
    expect.stringMatching(/save$/),
    expect.anything(),
  );
});

it("saves with the duplicate choices and offers undo", async () => {
  await upload();
  fireEvent.change(screen.getByLabelText("What to do with row 88"), {
    target: { value: "skip" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save 394 now, skip 18" }),
  );
  await waitFor(() =>
    expect(mockApiJson).toHaveBeenCalledWith(
      "/data-import/customers/save",
      expect.anything(),
    ),
  );
  const body = mockApiJson.mock.calls.find(
    (c) => c[0] === "/data-import/customers/save",
  )![1].body as FormData;
  expect(body.get("decisions")).toBe(JSON.stringify({ 88: "skip" }));
  expect(await screen.findByText("389 customers saved")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Undo this import" }),
  ).toBeInTheDocument();
});

it("filters rows to the ones that need a fix", async () => {
  await upload();
  fireEvent.click(screen.getByRole("button", { name: "Need a fix · 1" }));
  const rows = screen.getByRole("region", { name: "Rows to look at" });
  expect(within(rows).queryByText("A. M. Silva")).not.toBeInTheDocument();
});
