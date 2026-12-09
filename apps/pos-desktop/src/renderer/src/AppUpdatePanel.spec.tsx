/** @jest-environment jsdom */
import { afterEach, describe, expect, it } from "@jest/globals";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AppUpdate } from "../../shared/ipc-contract";
import { stubPos } from "../test/harness";
import { AppUpdatePanel } from "./AppUpdatePanel";

afterEach(cleanup);

const status = (over: Partial<AppUpdate>): AppUpdate => ({
  phase: "idle",
  currentVersion: "0.1.0",
  availableVersion: null,
  percent: null,
  lastCheckedAt: null,
  holds: [],
  problem: null,
  ...over,
});

describe("App updates on This counter (P7 #53)", () => {
  it("shows nothing in a development build", async () => {
    const pos = stubPos({ getAppUpdate: async () => status({ phase: "off" }) });
    const { container } = render(<AppUpdatePanel />);
    await waitFor(() => expect(pos.getAppUpdate).toHaveBeenCalled());
    await Promise.resolve();
    expect(container.innerHTML).toBe("");
  });

  it("says the counter is up to date", async () => {
    stubPos({ getAppUpdate: async () => status({}) });
    render(<AppUpdatePanel />);
    expect(await screen.findByText("Up to date")).toBeTruthy();
    expect(screen.getByText(/runs version 0\.1\.0\. Not checked yet\./)).toBeTruthy();
  });

  it("asks before installing, then backs up and installs", async () => {
    const pos = stubPos({
      getAppUpdate: async () => status({ phase: "ready", availableVersion: "0.2.0" }),
      installAppUpdate: async () => ({ ok: true, value: {} }),
    });
    render(<AppUpdatePanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Install and restart" }));
    expect(screen.getByText("Finish the sale on screen first")).toBeTruthy();
    expect(pos.installAppUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Back up and install" }));
    await waitFor(() => expect(pos.installAppUpdate).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Installing…")).toBeTruthy();
  });

  it("explains what the update waits for, with no install button", async () => {
    stubPos({
      getAppUpdate: async () =>
        status({
          phase: "ready",
          availableVersion: "0.2.0",
          holds: ["1 sale has no confirmed outcome. Confirm it on Sell first."],
        }),
    });
    render(<AppUpdatePanel />);
    expect(await screen.findByText(/It installs once everything here has reached the server: 1 sale/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install and restart" })).toBeNull();
  });

  it("shows why an install did not start", async () => {
    stubPos({
      getAppUpdate: async () => status({ phase: "ready", availableVersion: "0.2.0" }),
      installAppUpdate: async () => ({
        ok: false,
        error: { code: "BACKUP_FAILED", message: "The store could not be backed up, so the update did not start." },
      }),
    });
    render(<AppUpdatePanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Install and restart" }));
    fireEvent.click(screen.getByRole("button", { name: "Back up and install" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be backed up/);
  });
});
