import { render, screen } from "@testing-library/react";
import type { SecurityInfo } from "../types";
import { PinStatus } from "./manage-staff-modal";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

const security = (overrides: Partial<SecurityInfo> = {}): SecurityInfo => ({
  pin: {
    isSet: true,
    isLocked: false,
    lockedUntil: null,
    switchedOff: false,
    failedAttempts: 0,
    version: 3,
  },
  preparedCounters: [],
  sessions: [],
  ...overrides,
});

const counter = (label: string, current: boolean) => ({
  terminalId: label,
  branchId: "b1",
  branchName: "Main",
  counterLabel: label,
  preparedAt: "2026-10-31T09:00:00.000Z",
  pinVersion: current ? 3 : 2,
  current,
});

it("shows the PIN version and which counters are prepared or stale", () => {
  render(
    <PinStatus
      security={security({ preparedCounters: [counter("Front", true), counter("Back", false)] })}
    />,
  );
  expect(screen.getByText("Set")).toBeInTheDocument();
  expect(screen.getByText(/version 3/)).toBeInTheDocument();
  expect(screen.getByText(/Front/).closest("li")).toHaveTextContent("prepared");
  expect(screen.getByText(/Back/).closest("li")).toHaveTextContent(
    "needs preparing again since their PIN changed",
  );
  expect(screen.getByText(/can't unlock for them/)).toBeInTheDocument();
});

it("explains that the PIN is set at the counter when there isn't one", () => {
  render(
    <PinStatus
      security={security({
        pin: {
          isSet: false,
          isLocked: false,
          lockedUntil: null,
          switchedOff: false,
          failedAttempts: 0,
          version: 1,
        },
      })}
    />,
  );
  expect(screen.getByText("Not set")).toBeInTheDocument();
  expect(screen.getByText(/when they first sign in at a counter/)).toBeInTheDocument();
});

it("says a switched-off PIN needs their password, before any timed lock", () => {
  render(
    <PinStatus
      security={security({
        pin: {
          isSet: true,
          isLocked: true,
          lockedUntil: "2026-11-03T10:15:00.000Z",
          switchedOff: true,
          failedAttempts: 0,
          version: 3,
        },
      })}
    />,
  );
  expect(screen.getByText("Switched off after too many wrong PINs")).toBeInTheDocument();
  expect(screen.getByText(/once they sign in with their password/)).toBeInTheDocument();
});

it("shows the last counter sign-in and the counters they are signed in at now (W3 #65)", () => {
  render(
    <PinStatus
      security={security({
        lastCounterSignIn: {
          counterLabel: "Till 2",
          branchName: "Kandy",
          signedInAt: "2026-12-07T03:00:00.000Z",
        },
        counterSessions: [
          { id: "ws1", counterLabel: "Till 2", branchName: "Kandy", signedInAt: "2026-12-07T03:00:00.000Z" },
        ],
      })}
    />,
  );
  expect(screen.getByLabelText("Last counter sign-in")).toHaveTextContent("at Till 2 (Kandy)");
  expect(screen.getByText(/Signed in now at/)).toHaveTextContent("Till 2");
});

it("says Never for someone who has not signed in at a counter", () => {
  render(<PinStatus security={security({ lastCounterSignIn: null })} />);
  expect(screen.getByLabelText("Last counter sign-in")).toHaveTextContent("Never");
  expect(screen.queryByText(/Signed in now at/)).not.toBeInTheDocument();
});
