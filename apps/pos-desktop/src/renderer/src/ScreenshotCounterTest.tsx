/**
 * OB1 D1: "Test this counter" on fixture answers, for the screenshot build only
 * (`screenshot.html?page=counter-test`). The test receipt was confirmed a minute ago; the
 * drawer is the check to do now. This branch's offline counter is ready.
 */
import type { DeviceState } from "../../shared/ipc-contract";
import { CounterTestScreen } from "./CounterTest";
import { KeyMap, KeyMapProvider } from "./keymap";

export const counterTestShot = (search: string) =>
  new URLSearchParams(search).get("page") === "counter-test";

export function installCounterTestFixture() {
  (window as unknown as { pos: Record<string, unknown> }).pos = new Proxy(
    {
      listPrinters: async () => [
        { name: "EPSON TM-T82III", displayName: "EPSON TM-T82III" },
      ],
      printTestReceipt: async () => ({ ok: true, error: null }),
    } as Record<string, unknown>,
    {
      get: (target, name) =>
        typeof name === "string" && name in target
          ? target[name]
          : name === "then"
            ? undefined
            : () => new Promise(() => undefined),
    },
  );
}

const keys = new KeyMap();

export function CounterTestShot({ base }: { base: DeviceState }) {
  const enrollment = base.enrollment!;
  const state: DeviceState = {
    ...base,
    operator: {
      userId: enrollment.enrolledByUserId,
      fullName: "Sanduni Fernando",
      email: "sanduni@example.lk",
      branchRoles: [{ branchId: enrollment.branchId, role: "manager" }],
    },
    enrollment: {
      ...enrollment,
      branchName: "Nugegoda",
      counterLabel: "Front counter",
      enrolledByName: "Sanduni Fernando",
      lastTestReceipt: {
        confirmedAt: new Date(2026, 11, 12, 18, 18).getTime(),
        confirmedByName: "Sanduni Fernando",
        printerName: "EPSON TM-T82III",
      },
      offlineBackup: {
        ...enrollment.offlineBackup,
        authorizedAt: 1,
        activatedAt: 1,
      },
    },
  };
  return (
    <KeyMapProvider map={keys}>
      <CounterTestScreen
        state={state}
        api={{ reachable: true, latencyMs: 40 } as never}
        readiness={{
          ready: true,
          checkedAt: new Date().toISOString(),
          checks: [],
          offlineBackup: {
            grantExpiresAt: null,
            snapshotGeneratedAt: null,
            authorizedStaff: 4,
            usable: true,
            failures: 0,
            failure: null,
          },
        }}
        onDone={() => undefined}
      />
    </KeyMapProvider>
  );
}
