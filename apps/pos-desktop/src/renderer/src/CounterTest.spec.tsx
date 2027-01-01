/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import { deviceState, ids, renderWithKeys, stubPos } from "../test/harness";
import { CounterTestScreen } from "./CounterTest";
import {
  checkStates,
  counterTestPending,
  markCounterTestPending,
  NO_ANSWERS,
  offlineFact,
} from "./counter-test-model";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const enrollmentId = "00000000-0000-4000-8000-0000000000f1";
const enrolled = (extra: Record<string, unknown> = {}) =>
  deviceState({
    enrollment: {
      status: "active",
      branchId: ids.branch,
      branchName: "Nugegoda",
      branchCode: "NUG",
      registerId: ids.register,
      tillId: ids.till,
      counterLabel: "Front counter",
      label: "FRONT-PC",
      terminalId: "00000000-0000-4000-8000-0000000000a1",
      enrollmentId,
      enrolledAt: "2026-12-12T12:40:00.000Z",
      enrolledByUserId: ids.ana,
      enrolledByName: "Sanduni Fernando",
      lastTestReceipt: null,
      heldTestReceipt: null,
      ...extra,
    } as never,
  });

async function renderScreen(
  calls: Record<string, (...args: never[]) => unknown> = {},
  enrollment: Record<string, unknown> = {},
) {
  const pos = stubPos({
    listPrinters: async () => [
      { name: "EPSON", displayName: "EPSON TM-T82III" },
    ],
    printTestReceipt: async () => ({ ok: true, error: null }),
    confirmTestReceipt: async () => ({
      ok: true,
      value: {
        confirmedAt: "2026-12-12T12:48:00.000Z",
        confirmedByName: null,
        recorded: false,
      },
    }),
    ...calls,
  });
  const onDone = jest.fn();
  await act(async () => {
    renderWithKeys(
      <CounterTestScreen
        state={enrolled(enrollment)}
        api={{ reachable: true } as never}
        readiness={null}
        onDone={onDone}
      />,
    );
  });
  return { pos, onDone };
}

describe("Test this counter (OB1 D1)", () => {
  it("is step 4 of 5, between choosing the counter and staff sign-in", async () => {
    await renderScreen();
    expect(screen.getByText("Step 4 of 5")).toBeTruthy();
    const current = document.querySelector('[aria-current="step"]');
    expect(current?.textContent).toContain("Test this counter");
    expect(screen.getByText("Nugegoda · Front counter")).toBeTruthy();
  });

  it("prints a test receipt and saves it only once someone says it came out", async () => {
    const { pos } = await renderScreen();
    const printer = screen.getByRole("listitem", { name: "Receipt printer" });
    await act(async () => {
      fireEvent.click(
        within(printer).getByRole("button", { name: /Print test receipt/ }),
      );
    });
    expect(pos.printTestReceipt).toHaveBeenCalledWith({ printerName: "EPSON" });
    expect(pos.confirmTestReceipt).not.toHaveBeenCalled();
    expect(
      within(printer).getByText(
        "Did the test receipt come out, and is it readable?",
      ),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(
        within(printer).getByRole("button", { name: /Yes, it printed/ }),
      );
    });
    expect(pos.confirmTestReceipt).toHaveBeenCalledWith({
      printerName: "EPSON",
    });
    expect(printer.getAttribute("data-state")).toBe("ok");
    expect(
      screen
        .getByRole("listitem", { name: "Cash drawer" })
        .getAttribute("data-state"),
    ).toBe("now");
  });

  it("says whose sign-in records the test receipt", async () => {
    await renderScreen();
    expect(
      screen.getByText(/recorded when Sanduni Fernando signs in here/),
    ).toBeTruthy();
  });

  it("still shows the printer as checked after a restart, before anyone has signed in", async () => {
    await renderScreen(
      {},
      {
        heldTestReceipt: {
          printedAt: Date.UTC(2026, 11, 12, 12, 48),
          printerName: "EPSON",
        },
      },
    );
    const printer = screen.getByRole("listitem", { name: "Receipt printer" });
    expect(printer.getAttribute("data-state")).toBe("ok");
    expect(
      within(printer).getByText(/EPSON TM-T82III · test receipt printed/),
    ).toBeTruthy();
  });

  it("never traps anyone: Continue works with the question open and after a failed answer", async () => {
    let fail = true;
    const { onDone } = await renderScreen({
      confirmTestReceipt: async () =>
        fail
          ? { ok: false, error: { code: "X", message: "Not saved." } }
          : { ok: true, value: {} },
    });
    const printer = screen.getByRole("listitem", { name: "Receipt printer" });
    const click = (name: RegExp) =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name }));
      });
    await click(/Print test receipt/);
    await click(/Yes, it printed/);
    expect(within(printer).getByText("Not saved.")).toBeTruthy();
    await click(/Continue to staff sign-in/);
    expect(onDone).toHaveBeenCalledTimes(1);

    // A second try that works clears the complaint.
    fail = false;
    await click(/Yes, it printed/);
    expect(within(printer).queryByText("Not saved.")).toBeNull();
    expect(printer.getAttribute("data-state")).toBe("ok");
  });

  it("takes a scan, lets a counter with no drawer or scanner say so, and finishes", async () => {
    markCounterTestPending(enrollmentId);
    const { onDone } = await renderScreen();
    fireEvent.click(
      within(screen.getByRole("listitem", { name: "Cash drawer" })).getByRole(
        "button",
        { name: "No drawer" },
      ),
    );
    const scan = screen.getByLabelText("Scan a barcode");
    fireEvent.change(scan, { target: { value: "4792081000123" } });
    fireEvent.submit(scan.closest("form")!);
    expect(screen.getByText("Read 4792081000123")).toBeTruthy();
    expect(screen.getByText(/3 of 4 checked/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Continue to staff sign-in/ }),
    );
    expect(onDone).toHaveBeenCalled();
    expect(counterTestPending(enrollmentId)).toBe(false);
  });
});

describe("counter-test-model", () => {
  it("is pending only for a counter enrolled here", () => {
    expect(counterTestPending(enrollmentId)).toBe(false);
    markCounterTestPending(enrollmentId);
    expect(counterTestPending(enrollmentId)).toBe(true);
    expect(counterTestPending(undefined)).toBe(false);
  });

  it("marks the first open check as the one to do now", () => {
    expect(checkStates({ ...NO_ANSWERS, printed: true }, "skipped")).toEqual({
      printer: "ok",
      drawer: "now",
      scanner: "todo",
      offline: "skipped",
    });
  });

  it("says what this counter does when the internet goes down", () => {
    expect(offlineFact(enrolled(), null).state).toBe("skipped");
    const nominated = enrolled({
      offlineBackup: {
        authorizedAt: 1,
        authorizedByUserId: null,
        authorizedByFullName: null,
        activatedAt: 2,
        activatedByUserId: null,
        activatedByFullName: null,
      },
    });
    expect(offlineFact(nominated, null).state).toBe("problem");
    const ready = offlineFact(nominated, {
      ready: true,
      checkedAt: "",
      checks: [],
      offlineBackup: {
        grantExpiresAt: null,
        snapshotGeneratedAt: null,
        authorizedStaff: 4,
        usable: true,
        failures: 0,
        failure: null,
      },
    });
    expect(ready).toEqual({
      state: "ok",
      detail:
        "This branch's offline counter. 4 people can sign in here if the internet goes down.",
    });
  });
});
