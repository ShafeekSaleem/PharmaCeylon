/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { CounterCount } from "@pharmaceylon/shared";
import { renderWithKeys, stubPos } from "../test/harness";
import { CounterWork } from "./CounterWork";
import { KeyScope } from "./keymap";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function count(status: string, counted: Array<number | null> = [null, null], blindCount = false): CounterCount {
  return {
    id: id(1), stocktakeNumber: "ST-0012", status, blindCount, title: "Front shelves", areaLabel: "Aisle 2",
    scheduledFor: null, startedAt: null, postedAt: null, counter: null,
    assignments: [{ id: id(9), areaLabel: null, user: { id: id(8), fullName: "Kasun J." } }],
    lines: counted.map((countedQty, n) => ({
      id: id(20 + n), batchId: id(30 + n), systemQty: blindCount ? null : 10 + n, countedQty,
      countStatus: countedQty === null ? "pending" : "counted", condition: "saleable", note: null,
      product: { id: id(40 + n), sku: `P${n}`, name: n === 0 ? "Paracetamol 500mg" : "Cetirizine 10mg" },
      batch: { id: id(30 + n), batchNo: `B${n}`, expiryDate: "2027-06-01T00:00:00.000Z" },
      countEntries: countedQty === null ? [] : [{ id: id(50 + n), countedQty, isRecount: false, countedAt: "2026-12-02T08:00:00Z", counter: { id: id(7), fullName: "Dilini F." } }],
    })),
  };
}

let pos: ReturnType<typeof stubPos>;
let current: CounterCount;

beforeEach(() => {
  current = count("scheduled");
  pos = stubPos({
    counterWork: async () => ({ ok: true, value: [] }),
    refundsReady: async () => ({ ok: true, value: [] }),
    stockCasesReady: async () => ({ ok: true, value: [] }),
    pendingCommands: async () => [],
    undoableImports: async () => ({ ok: true, value: [] }),
    counterCounts: async () => ({ ok: true, value: [current] }),
    counterCount: async () => ({ ok: true, value: current }),
    saveCounterCounts: async ({ lines }: { lines: Array<{ batchId: string; countedQty: number }> }) => {
      current = {
        ...current,
        lines: current.lines.map((l) => {
          const typed = lines.find((x) => x.batchId === l.batchId);
          return typed ? { ...l, countedQty: typed.countedQty } : l;
        }),
      };
      return { ok: true, value: current };
    },
    counterCountStep: async ({ step }: { step: "start" | "submit" | "complete" }) => {
      if (step === "start") current = { ...current, status: "counting" };
      return { ok: true, value: { reference: "ST-0012", step, alreadyApplied: false, at: "2026-12-02T09:00:00.000Z" } };
    },
  });
});
afterEach(cleanup);

async function renderCounts() {
  renderWithKeys(
    <KeyScope active>
      <CounterWork you="Sachini Rathnayake" counterLabel="Counter 2" />
    </KeyScope>,
  );
  await act(async () => undefined);
  fireEvent.click(within(screen.getByRole("group", { name: "Kind of work" })).getByRole("button", { name: /^Counts/ }));
  await act(async () => undefined);
  return screen.getByRole("region", { name: "Stock count ST-0012" });
}

describe("the Counts filter (W5 #67, D-W3)", () => {
  it("is left out of All and the badge, and opens a planned count with one signed step", async () => {
    const pane = await renderCounts();
    expect(within(screen.getByRole("group", { name: "Kind of work" })).getByRole("button", { name: /^All/ }).textContent).toContain("0");
    expect(within(pane).getByText(/Kasun J\./)).toBeTruthy();
    expect(within(pane).queryByLabelText(/^Counted /)).toBeNull();
    fireEvent.click(within(pane).getByRole("button", { name: /Open the count/ }));
    await waitFor(() => expect(pos.counterCountStep).toHaveBeenCalledWith({ id: id(1), step: "start" }));
    await waitFor(() => expect(within(pane).getAllByLabelText(/^Counted /)).toHaveLength(2));
    expect(within(pane).getByText("Opened ST-0012. Count its lines.")).toBeTruthy();
  });

  it("saves typed lines only, and sends for review once every line is counted", async () => {
    current = count("counting", [12, null]);
    const pane = await renderCounts();
    const send = within(pane).getByRole("button", { name: /Send for review/ }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(within(pane).getByText("Dilini F.")).toBeTruthy();
    fireEvent.change(within(pane).getByLabelText("Counted Cetirizine 10mg batch B1"), { target: { value: "9" } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(pos.counterCountStep).toHaveBeenCalledWith({ id: id(1), step: "submit" }));
    // Saved first, with the one line typed here; the line counted elsewhere is not resent.
    expect(pos.saveCounterCounts).toHaveBeenCalledWith({ id: id(1), lines: [{ batchId: id(31), countedQty: 9 }] });
    await waitFor(() => expect(screen.getByText(/Sent ST-0012 for review/)).toBeTruthy());
  });

  it("keeps a blind count blind and refuses a count that isn't whole units", async () => {
    current = count("counting", [null, null], true);
    const pane = await renderCounts();
    expect(within(pane).queryByRole("columnheader", { name: "Expected" })).toBeNull();
    fireEvent.change(within(pane).getByLabelText("Counted Paracetamol 500mg batch B0"), { target: { value: "2.5" } });
    expect(within(pane).getByRole("alert").textContent).toContain("1 count isn't a whole number of units.");
    expect((within(pane).getByRole("button", { name: /Save counts/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("does nothing while offline", async () => {
    current = count("counting", [1, 2]);
    renderWithKeys(
      <KeyScope active>
        <CounterWork you="Sachini Rathnayake" counterLabel="Counter 2" online={false} />
      </KeyScope>,
    );
    await act(async () => undefined);
    fireEvent.click(within(screen.getByRole("group", { name: "Kind of work" })).getByRole("button", { name: /^Counts/ }));
    await act(async () => undefined);
    const pane = screen.getByRole("region", { name: "Stock count ST-0012" });
    expect((within(pane).getByRole("button", { name: /Send for review/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(pane).getByText(/This counter is offline/)).toBeTruthy();
    expect(pos.counterCountStep).not.toHaveBeenCalled();
  });
});
