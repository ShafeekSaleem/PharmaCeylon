import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { apiFetch, apiJson } from "@/lib/auth-client";
import { pharmacyDay } from "@/lib/pharmacy-day";
import PrescriptionsPage from "./page";

let search = new URLSearchParams();
const replace = jest.fn();
let permissionKeys: string[] = [];
let branchId = "branch-a";
jest.mock("next/navigation", () => ({
  useSearchParams: () => search,
  useRouter: () => ({ push: jest.fn(), replace }),
}));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn(), apiFetch: jest.fn() }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId }) }));
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys }) }));

const api = jest.mocked(apiJson);
/** A calendar date this many days from the pharmacy's today, as the API sends it. */
const day = (offset: number) => new Date(pharmacyDay() + offset * 86_400_000).toISOString();
/** Mid-morning (UTC) that many days from today. */
const moment = (offset: number) => day(offset).replace("T00:00", "T10:30");

const pharmacist = { id: "u-pharm", fullName: "Dilshan Wickramasinghe", slmcNumber: "PH-1234" };
const base = {
  patientName: "Nimal Perera",
  doctorName: "Silva",
  doctorRegNo: "SLMC-9921",
  issuedOn: day(-40),
  validUntil: null as string | null,
  notes: null,
  customer: null,
  recordedBy: { id: "u-cashier", fullName: "Sachini Rathnayake" },
  checkedBy: null as typeof pharmacist | null,
  _count: { sales: 0 },
  dispensings: [] as unknown[],
};
const sale = {
  saleId: "sale-9",
  invoiceNo: "INV-0009",
  status: "posted",
  dispensedAt: moment(-5),
  dispensedBy: pharmacist,
};
const checked = {
  ...base,
  id: "rx-1",
  rxNumber: "RX-00041",
  customer: { id: "c1", fullName: "Nimal Perera", phone: "0771234501" },
  checkedBy: pharmacist,
  validUntil: day(1),
  _count: { sales: 2 },
  dispensings: [sale],
};
const lapsed = {
  ...base,
  id: "rx-2",
  rxNumber: "RX-00042",
  patientName: "Walk-in",
  validUntil: day(-15),
  _count: { sales: 1 },
  dispensings: [sale],
};
const open = { ...base, id: "rx-3", rxNumber: "RX-00043" };
const views = { all: 3, not_checked: 2, not_dispensed: 1, runs_out: 1, valid: 2, expired: 1 };
const summary = { total: 3, valid: 2, notChecked: 2, runsOut: { count: 1, soonest: day(1).slice(0, 10) } };
const items = [
  { id: "i1", name: "Amoxil 500", batchNo: "B-1", expiryDate: "2028-04-30", qty: 21, needsPrescription: true },
  { id: "i2", name: "Hand cream", batchNo: "B-2", expiryDate: "2027-12-31", qty: 1, needsPrescription: false },
];

/** Answers each path's record; the register otherwise. */
function serve(extra: Record<string, unknown> = {}, register: object = { views, summary }) {
  api.mockImplementation(async (path: string) => {
    if (path in extra) return extra[path];
    const record = [checked, lapsed, open].find((row) => path === `/prescriptions/${row.id}/record`);
    if (record)
      return {
        ...record,
        branch: { id: "branch-a", name: "Colombo — Main" },
        revision: 1,
        validityMonths: 3,
        canManage: true,
        dispensings: record.dispensings.map((d) => ({ ...(d as object), grandTotal: "1250.00", items })),
      };
    if (path.startsWith("/prescriptions/register?"))
      return {
        items: [checked, lapsed, open],
        total: 3,
        prescribers: [{ name: "Silva", count: 2 }, { name: "Wijesinghe", count: 7 }],
        ...register,
      };
    throw new Error(`Unexpected request ${path}`);
  });
}
const row = async (rx: string) => (await screen.findByText(rx)).closest("tr")!;
const lastQuery = () =>
  new URLSearchParams(
    api.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/prescriptions/register?")).at(-1)!.split("?")[1],
  );
async function openSheet(rx: string) {
  render(<PrescriptionsPage />);
  fireEvent.click(await screen.findByText(rx));
  const sheet = await screen.findByRole("dialog");
  await within(sheet).findByRole("tab", { name: "Overview" });
  return sheet;
}

beforeEach(() => {
  search = new URLSearchParams();
  permissionKeys = ["prescriptions.view", "prescriptions.export", "sales.view", "customers.view"];
  branchId = "branch-a";
  api.mockReset();
  serve();
});

describe("the prescription register", () => {
  it("sums up the whole branch in the header", async () => {
    render(<PrescriptionsPage />);
    expect(await screen.findByText("3 at this branch · 2 still valid")).toBeInTheDocument();
    expect(screen.getByText("2 not checked by a pharmacist · 1 runs out tomorrow")).toBeInTheDocument();
  });

  it("shows which pharmacist checked each, with their SLMC number, or that none did", async () => {
    render(<PrescriptionsPage />);
    const first = within(await row("RX-00041"));
    expect(first.getByText("Dilshan Wickramasinghe")).toBeInTheDocument();
    expect(first.getByText("SLMC PH-1234")).toBeInTheDocument();
    expect(first.getByText("0771234501")).toBeInTheDocument();
    const second = within(await row("RX-00042"));
    expect(second.getByText("Not checked")).toBeInTheDocument();
    expect(second.getByText("Not linked to a customer")).toBeInTheDocument();
  });

  it("shows the latest sale, how often it was dispensed and how long it is valid", async () => {
    render(<PrescriptionsPage />);
    const first = within(await row("RX-00041"));
    expect(first.getByText(/· 2 times$/)).toBeInTheDocument();
    expect(first.getByText("INV-0009")).toBeInTheDocument();
    expect(first.getByText("Runs out tomorrow")).toBeInTheDocument();
    const third = within(await row("RX-00043"));
    expect(third.getByText("Not yet")).toBeInTheDocument();
    expect(third.getByText("No end date")).toBeInTheDocument();
  });

  it("flags a sale made after the prescription ended", async () => {
    render(<PrescriptionsPage />);
    const second = within(await row("RX-00042"));
    expect(second.getByText("10 days after it ended")).toBeInTheDocument();
    expect(second.getByText(/^Expired /)).toBeInTheDocument();
  });

  it("doesn't flag a sale made late on the prescription's last day in Sri Lanka", async () => {
    const at = day(-15).replace("T00:00", "T18:00"); // 23:30 there
    serve({}, { items: [{ ...lapsed, dispensings: [{ ...sale, dispensedAt: at }] }] });
    render(<PrescriptionsPage />);
    const second = within(await row("RX-00042"));
    expect(second.queryByText(/after it ended/)).toBeNull();
    expect(second.getByText("INV-0009")).toBeInTheDocument();
  });

  it("says where recording, checking and dispensing happen, and offers none of them", async () => {
    render(<PrescriptionsPage />);
    await row("RX-00041");
    expect(screen.getByText("Recorded, checked and dispensed at the counter")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /record|add|new|dispense$/i })).toBeNull();
  });
});

describe("finding a prescription", () => {
  it("narrows by a quick filter, and clears it when pressed again", async () => {
    render(<PrescriptionsPage />);
    await row("RX-00041");
    fireEvent.click(screen.getByRole("button", { name: /^Not dispensed/ }));
    await waitFor(() => expect(lastQuery().get("status")).toBe("not_dispensed"));
    fireEvent.click(screen.getByRole("button", { name: /^Not dispensed/ }));
    await waitFor(() => expect(lastQuery().get("status")).toBeNull());
  });

  it("applies the Filter panel only on Apply, and says what is applied", async () => {
    render(<PrescriptionsPage />);
    await row("RX-00041");
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const panel = screen.getByRole("dialog", { name: "Prescription filters" });
    fireEvent.click(within(panel).getByRole("button", { name: /Any doctor/ }));
    fireEvent.click(await screen.findByRole("option", { name: /Dr Wijesinghe/ }));
    expect(lastQuery().get("prescriber")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(lastQuery().get("prescriber")).toBe("Wijesinghe"));
    expect(screen.getByText("Doctor: Dr Wijesinghe")).toBeInTheDocument();
  });

  it("opens already searched from a sale's link", async () => {
    search = new URLSearchParams("q=RX-00041");
    render(<PrescriptionsPage />);
    await row("RX-00041");
    expect(lastQuery().get("q")).toBe("RX-00041");
  });

  it("sorts every match on the server, not the page on screen", async () => {
    render(<PrescriptionsPage />);
    await row("RX-00041");
    fireEvent.click(screen.getByRole("columnheader", { name: /Valid until/ }));
    await waitFor(() => expect(Object.fromEntries(lastQuery())).toMatchObject({ sort: "validUntil", dir: "asc" }));
  });

  it("offers only All when an older API can't filter by the others", async () => {
    serve({}, {});
    render(<PrescriptionsPage />);
    await row("RX-00041");
    expect(screen.queryByRole("button", { name: /^Not checked/ })).toBeNull();
    expect(screen.getByText("Every prescription recorded at this branch.")).toBeInTheDocument();
  });
});

describe("the export", () => {
  it("asks for the list as filtered, without the page", async () => {
    jest.mocked(apiFetch).mockResolvedValue({
      ok: false, status: 400, text: async () => JSON.stringify({ message: "Narrow the list first." }),
    } as never);
    render(<PrescriptionsPage />);
    await row("RX-00041");
    fireEvent.click(screen.getByRole("button", { name: /^Expired/ }));
    await waitFor(() => expect(lastQuery().get("status")).toBe("expired"));
    await row("RX-00041");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/prescriptions/register/export?status=expired"));
    expect(await screen.findByText("Narrow the list first.")).toBeInTheDocument();
  });

  it("isn't offered without prescriptions.export", async () => {
    permissionKeys = ["prescriptions.view"];
    render(<PrescriptionsPage />);
    await row("RX-00041");
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });
});

describe("the side panel", () => {
  it("shows what was sold, tagging only the items that needed the prescription", async () => {
    const sheet = within(await openSheet("RX-00041"));
    const table = within(sheet.getByRole("table", { name: "Items on INV-0009" }));
    expect(within(table.getByText("Amoxil 500").closest("tr")!).getByText("Rx")).toBeInTheDocument();
    expect(within(table.getByText("Hand cream").closest("tr")!).queryByText("Rx")).toBeNull();
    expect(table.getByText("04/2028")).toBeInTheDocument();
    expect(sheet.getByText("LKR 1,250.00")).toBeInTheDocument();
    expect(sheet.getByText("Latest 1 of 2 sales")).toBeInTheDocument();
    expect(sheet.getByRole("link", { name: "Nimal Perera" })).toHaveAttribute("href", "/customers/c1");
    expect(sheet.getByRole("link", { name: /Open sale/ })).toHaveAttribute("href", "/sales?sale=sale-9");
    expect(sheet.queryByText("Dispensed after it ended.")).toBeNull();
  });

  it("warns when it was dispensed after it ended", async () => {
    const sheet = within(await openSheet("RX-00042"));
    expect(sheet.getByText("Dispensed after it ended.")).toBeInTheDocument();
    expect(sheet.getAllByText("10 days after it ended").length).toBeGreaterThan(0);
    expect(sheet.getByText("Was valid for 25 days")).toBeInTheDocument();
  });

  it("says when nothing was dispensed yet, and closes with Done", async () => {
    const sheet = within(await openSheet("RX-00043"));
    expect(sheet.getByText("Not dispensed yet")).toBeInTheDocument();
    expect(sheet.queryByRole("link", { name: /Open sale/ })).toBeNull();
    fireEvent.click(sheet.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists its activity and adds a note to it", async () => {
    const at = moment(-5);
    serve({
      "/prescriptions/rx-1/activity": [
        { id: "s", kind: "prescription.dispensed", at, actor: { id: "u", fullName: "Dinesh" },
          details: { saleId: "sale-8", invoiceNo: "INV-0008", saleStatus: "voided", dispensedBy: null } },
        { id: "r", kind: "prescription.recorded", at, actor: { id: "u", fullName: "Sachini" }, details: { checkedBy: null } },
      ],
      "/prescriptions/rx-1/notes": { id: "n", kind: "prescription.note", at, actor: null, body: "Called the doctor", details: {} },
    });
    const sheet = within(await openSheet("RX-00041"));
    fireEvent.click(sheet.getByRole("tab", { name: "Activity" }));
    expect(await sheet.findByText("Sold, then voided")).toBeInTheDocument();
    expect(sheet.getByText("Not checked by a pharmacist")).toBeInTheDocument();
    fireEvent.change(sheet.getByLabelText("Note for the team"), { target: { value: " Called the doctor " } });
    await act(async () => void fireEvent.click(sheet.getByRole("button", { name: "Add note" })));
    expect(api).toHaveBeenCalledWith("/prescriptions/rx-1/notes", {
      method: "POST",
      body: JSON.stringify({ body: "Called the doctor" }),
    });
    expect(within(sheet.getByRole("list", { name: "Prescription activity" })).getByText("Called the doctor")).toBeInTheDocument();
    expect(sheet.getByLabelText("Note for the team")).toHaveValue("");
  });

  it("names receipts and the patient without linking to pages the person can't open", async () => {
    permissionKeys = ["prescriptions.view"];
    serve({
      "/prescriptions/rx-1/activity": [
        { id: "s", kind: "prescription.dispensed", at: moment(-5), actor: null,
          details: { saleId: "sale-9", invoiceNo: "INV-0009", saleStatus: "posted", dispensedBy: null } },
      ],
    });
    const sheet = within(await openSheet("RX-00041"));
    expect(sheet.getByText("INV-0009")).toBeInTheDocument();
    expect(sheet.queryByRole("link")).toBeNull();
    fireEvent.click(sheet.getByRole("tab", { name: "Activity" }));
    expect(await sheet.findByText(/INV-0009/)).toBeInTheDocument();
    expect(sheet.queryByRole("link")).toBeNull();
  });

  it("keeps a note saved before the activity has loaded", async () => {
    const note = { id: "n", kind: "prescription.note", at: moment(0), actor: null, body: "Called the doctor", details: {} };
    const recorded = { id: "r", kind: "prescription.recorded", at: moment(-5), actor: null, details: { checkedBy: null } };
    let answerFirst: (entries: unknown[]) => void = () => undefined;
    const first = new Promise<unknown[]>((resolve) => (answerFirst = resolve));
    let reads = 0;
    serve();
    const rest = api.getMockImplementation()!;
    api.mockImplementation(async (path, init) => {
      if (path === "/prescriptions/rx-1/activity") return ++reads === 1 ? first : [note, recorded];
      if (path === "/prescriptions/rx-1/notes") return note;
      return rest(path, init);
    });
    const sheet = within(await openSheet("RX-00041"));
    fireEvent.click(sheet.getByRole("tab", { name: "Activity" }));
    fireEvent.change(sheet.getByLabelText("Note for the team"), { target: { value: "Called the doctor" } });
    await act(async () => void fireEvent.click(sheet.getByRole("button", { name: "Add note" })));
    const list = await sheet.findByRole("list", { name: "Prescription activity" });
    // The first read, from before the note, answers last: it must not take the note away.
    await act(async () => answerFirst([recorded]));
    expect(within(list).getByText("Called the doctor")).toBeInTheDocument();
  });

  it("opens the prescription a link names, and keeps the one on screen in the address", async () => {
    search = new URLSearchParams("rx=rx-2");
    render(<PrescriptionsPage />);
    expect(await screen.findByRole("dialog", { name: "RX-00042" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(replace).toHaveBeenLastCalledWith("/prescriptions", { scroll: false });
    fireEvent.click(await screen.findByText("RX-00041"));
    expect(replace).toHaveBeenLastCalledWith("/prescriptions?rx=rx-1", { scroll: false });
  });

  it("opens one from another branch of a link, and says it isn't in this list", async () => {
    search = new URLSearchParams("rx=rx-far");
    serve({ "/prescriptions/rx-far/record": { ...open, id: "rx-far", rxNumber: "RX-00900", branch: { id: "branch-z", name: "Galle" } } });
    render(<PrescriptionsPage />);
    expect(await screen.findByText(/Recorded at Galle, so it isn't in the list behind/)).toBeInTheDocument();
  });

  it("closes when the branch changes: the other branch has its own register", async () => {
    const view = render(<PrescriptionsPage />);
    fireEvent.click(await screen.findByText("RX-00041"));
    await screen.findByRole("dialog");
    branchId = "branch-b";
    view.rerender(<PrescriptionsPage />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("changing a prescription", () => {
  const record = (extra: object) => ({
    "/prescriptions/rx-3/record": {
      ...open, branch: { id: "branch-a", name: "Colombo" }, revision: 4, validityMonths: 3, canManage: true, ...extra,
    },
  });
  const sent = (path: string) => JSON.parse(String(api.mock.calls.find(([p, init]) => p === path && init)![1]!.body));

  it("corrects what was typed wrong, and says a pharmacist has to check it again", async () => {
    serve({ ...record({ checkedBy: pharmacist }), "/prescriptions/rx-3/correct": { id: "rx-3" } });
    const sheet = within(await openSheet("RX-00043"));
    fireEvent.click(sheet.getByRole("button", { name: "Correct" }));
    const dialog = within(screen.getByRole("dialog", { name: "Correct RX-00043" }));
    expect(dialog.getByText(/Dilshan Wickramasinghe's check is cleared/)).toBeInTheDocument();
    expect(dialog.getByText(/it lasts 3 months from its issue date/)).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText(/^Patient/), { target: { value: " Nimal Pereira " } });
    await act(async () => void fireEvent.click(dialog.getByRole("button", { name: "Save correction" })));
    expect(sent("/prescriptions/rx-3/correct")).toEqual({
      revision: 4, patientName: "Nimal Pereira", doctorName: "Silva", doctorRegNo: "SLMC-9921",
      issuedOn: day(-40).slice(0, 10), validUntil: null,
    });
    expect(screen.queryByRole("dialog", { name: "Correct RX-00043" })).toBeNull();
  });

  it("names the rule's end date it keeps, and says when the branch has no counter to check at", async () => {
    serve(record({ checkedBy: pharmacist, validUntil: "2027-02-28T00:00:00.000Z", validUntilSource: "rule", hasCounter: false }));
    const sheet = within(await openSheet("RX-00043"));
    fireEvent.click(sheet.getByRole("button", { name: "Correct" }));
    const dialog = within(screen.getByRole("dialog", { name: "Correct RX-00043" }));
    expect(dialog.getByText(/^Ends 28 Feb 2027 by pharmacy rule/)).toBeInTheDocument();
    expect(dialog.getByText(/Colombo isn't live on PharmaCeylon POS yet/)).toBeInTheDocument();
  });

  it("can't correct one that was dispensed, but can still cancel it with a reason", async () => {
    serve({ "/prescriptions/rx-1/cancel": { id: "rx-1" } });
    const sheet = within(await openSheet("RX-00041"));
    expect(sheet.getByRole("button", { name: "Correct" })).toBeDisabled();
    expect(sheet.queryByRole("button", { name: /customer/ })).toBeNull();
    fireEvent.click(sheet.getByRole("button", { name: "Cancel prescription" }));
    const dialog = within(screen.getByRole("dialog", { name: "Cancel RX-00041?" }));
    const confirm = dialog.getByRole("button", { name: "Cancel prescription" });
    expect(confirm).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/Why is it cancelled/), { target: { value: "Recorded twice" } });
    await act(async () => void fireEvent.click(confirm));
    expect(sent("/prescriptions/rx-1/cancel")).toEqual({ reason: "Recorded twice" });
  });

  it("links a walk-in's to a customer found by name", async () => {
    serve({
      ...record({}),
      "/customers?q=Nimal+Perera&take=8": [{ id: "c9", fullName: "Nimal Perera", phone: "0770001111" }],
      "/prescriptions/rx-3/customer": { id: "rx-3" },
    });
    const sheet = within(await openSheet("RX-00043"));
    fireEvent.click(sheet.getByRole("button", { name: "Link to customer" }));
    const dialog = within(screen.getByRole("dialog", { name: "Link to a customer" }));
    fireEvent.click(await dialog.findByRole("button", { name: /0770001111/ }));
    await act(async () => void fireEvent.click(dialog.getByRole("button", { name: "Link to Nimal Perera" })));
    expect(sent("/prescriptions/rx-3/customer")).toEqual({ customerId: "c9" });
  });

  it("keeps the dialog open with the reason when the change is refused", async () => {
    serve(record({}));
    const sheet = within(await openSheet("RX-00043"));
    const rest = api.getMockImplementation()!;
    api.mockImplementation(async (path, init) => {
      if (path === "/prescriptions/rx-3/cancel") throw new Error("RX-00043 was cancelled.");
      return rest(path, init);
    });
    fireEvent.click(sheet.getByRole("button", { name: "Cancel prescription" }));
    const dialog = within(screen.getByRole("dialog", { name: "Cancel RX-00043?" }));
    fireEvent.change(dialog.getByLabelText(/Why/), { target: { value: "Recorded twice" } });
    await act(async () => void fireEvent.click(dialog.getByRole("button", { name: "Cancel prescription" })));
    expect(dialog.getByText("RX-00043 was cancelled.")).toBeInTheDocument();
  });

  it("offers nothing to someone who can't manage prescriptions, or on a cancelled one", async () => {
    serve(record({ canManage: false }));
    const sheet = within(await openSheet("RX-00043"));
    expect(sheet.queryByRole("button", { name: /Correct|Cancel prescription|customer/ })).toBeNull();
  });

  it("says who cancelled it and why, and that the pharmacy's rule set an end date", async () => {
    serve(record({
      cancelled: { at: moment(-1), reason: "Doctor replaced it", by: { id: "u", fullName: "Kavindi" } },
      validUntil: day(50), validUntilSource: "rule",
    }));
    const sheet = within(await openSheet("RX-00043"));
    expect(sheet.getByText(/^Cancelled on .* by Kavindi\.$/)).toBeInTheDocument();
    expect(sheet.getByText("Doctor replaced it")).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Correct" })).toBeNull();
    expect(sheet.getByText(/set by pharmacy rule/)).toBeInTheDocument();
  });

  it("shows a correction's old and new details in the activity", async () => {
    serve({
      ...record({}),
      "/prescriptions/rx-3/activity": [
        { id: "e", kind: "prescription.corrected", at: moment(-1), actor: { id: "u", fullName: "Kavindi" }, details: {
          changes: [{ field: "issuedOn", from: "2026-11-02", to: "2026-11-12" }, { field: "doctorRegNo", from: null, to: "9921" }],
          clearedCheck: { fullName: "Dilshan", slmcNumber: "PH-1" } } },
        { id: "l", kind: "prescription.linked", at: moment(-2), actor: null, details: { from: null, to: { id: "c9", fullName: "Nimal" } } },
      ],
    });
    const sheet = within(await openSheet("RX-00043"));
    fireEvent.click(sheet.getByRole("tab", { name: "Activity" }));
    expect((await sheet.findByText("12 Nov 2026")).closest("li")).toHaveTextContent("Issued on: 2 Nov 2026 → 12 Nov 2026");
    expect(sheet.getByText("9921").closest("li")).toHaveTextContent("Doctor reg. no.: none → 9921");
    expect(sheet.getByText(/Dilshan's check was cleared/)).toBeInTheDocument();
    expect(sheet.getByRole("link", { name: "Nimal" })).toHaveAttribute("href", "/customers/c9");
  });
});
