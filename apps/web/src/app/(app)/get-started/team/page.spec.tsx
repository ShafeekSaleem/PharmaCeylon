import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { TeamView } from "@pharmaceylon/shared";
import TeamStepPage from "./page";

const mockApiJson = jest.fn();
const mockInvite = jest.fn();
const mockResend = jest.fn();

jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ branchId: "branch-a" }),
}));
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({ userRoles: ["owner"] }),
}));
jest.mock("@/lib/auth-client", () => ({
  apiJson: (...args: unknown[]) => mockApiJson(...args),
}));
jest.mock("@/lib/setup-readiness-client", () => ({
  notifySetupJourneyChanged: jest.fn(),
}));
jest.mock("../../users/api", () => ({
  createStaffInvitation: (input: unknown) => mockInvite(input),
  resendStaffInvitation: (id: string) => mockResend(id),
}));
jest.mock("../../users/hooks/use-roles", () => ({
  useRoles: () => ({
    roles: [
      { id: "r-o", key: "owner", name: "Owner", isSystem: true },
      { id: "r-m", key: "manager", name: "Manager", isSystem: true },
      { id: "r-c", key: "cashier", name: "Cashier", isSystem: true },
      { id: "r-x", key: "night-lead", name: "Night lead", isSystem: false },
    ],
  }),
}));

const team: TeamView = {
  branchId: "branch-a",
  branchName: "Nugegoda",
  worksAlone: false,
  counterReady: 1,
  counterTotal: 2,
  people: [
    {
      key: "user:o",
      userId: "o",
      invitationId: null,
      name: "Nadeesha Perera",
      email: "nadeesha@lankacare.lk",
      phone: null,
      roleLabel: "Owner",
      status: "you",
      counterReady: false,
    },
    {
      key: "invite:i-1",
      userId: null,
      invitationId: "i-1",
      name: "Kamal Silva",
      email: "kamal@lankacare.lk",
      phone: "077 345 6789",
      roleLabel: "Cashier",
      status: "invited",
      counterReady: false,
    },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockApiJson.mockImplementation((url: string) =>
    url.endsWith("/works-alone")
      ? Promise.resolve({ ...team, worksAlone: true })
      : Promise.resolve(team),
  );
});

it("has separate Name, Phone number and Email boxes for each person, never one combined box", async () => {
  render(<TeamStepPage />);
  expect(await screen.findByLabelText("Name, person 1")).toBeInTheDocument();
  expect(screen.getByLabelText("Phone number, person 1")).toBeInTheDocument();
  expect(screen.getByLabelText("Email, person 1")).toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: /people to add/i }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add another person" }));
  expect(screen.getByLabelText("Name, person 2")).toBeInTheDocument();
  expect(screen.getByLabelText("Phone number, person 2")).toBeInTheDocument();
  // The owner role isn't offered for staff.
  expect(
    within(screen.getByLabelText("Role, person 1")).queryByRole("option", {
      name: "Owner",
    }),
  ).not.toBeInTheDocument();
});

it("lists the team with phone numbers and resends an invite", async () => {
  mockResend.mockResolvedValue({ ok: true });
  render(<TeamStepPage />);
  const row = (await screen.findByText("Kamal Silva")).closest("tr")!;
  expect(within(row).getByText("kamal@lankacare.lk")).toBeInTheDocument();
  expect(within(row).getByText("077 345 6789")).toBeInTheDocument();
  expect(within(row).getByText("Invited")).toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button", { name: "Resend" }));
  await waitFor(() => expect(mockResend).toHaveBeenCalledWith("i-1"));
});

it("checks each row, then sends one invite per person with the phone on its own", async () => {
  mockInvite.mockResolvedValue({ id: "new" });
  render(<TeamStepPage />);
  fireEvent.change(await screen.findByLabelText("Name, person 1"), {
    target: { value: "Ruwan Jayasuriya" },
  });
  fireEvent.change(screen.getByLabelText("Phone number, person 1"), {
    target: { value: "0773456" },
  });
  fireEvent.change(screen.getByLabelText("Email, person 1"), {
    target: { value: "ruwan@lankacare.lk" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add to list" }));
  expect(
    screen.getByText(/7 digits; Sri Lankan phone numbers have 10/),
  ).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Phone number, person 1"), {
    target: { value: "+94 77 222 3333" },
  });
  fireEvent.change(screen.getByLabelText("Role, person 1"), {
    target: { value: "night-lead" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add to list" }));
  const draft = screen.getByText("Ruwan Jayasuriya").closest("tr")!;
  expect(within(draft).getByText("Not sent")).toBeInTheDocument();
  expect(within(draft).getByText("077 222 3333")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Send 1 invite" }));
  await waitFor(() =>
    expect(mockInvite).toHaveBeenCalledWith({
      fullName: "Ruwan Jayasuriya",
      email: "ruwan@lankacare.lk",
      phone: "077 222 3333",
      assignments: [{ branchId: "branch-a", role: "custom", roleId: "r-x" }],
    }),
  );
  expect(await screen.findByText("1 invite sent.")).toBeInTheDocument();
});

it("lets the owner say they work alone", async () => {
  render(<TeamStepPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "I work alone at this branch" }),
  );
  expect(
    await screen.findByText(/You said you work alone at Nugegoda/),
  ).toBeInTheDocument();
  expect(mockApiJson).toHaveBeenCalledWith(
    "/setup/readiness/team/works-alone",
    expect.objectContaining({ body: JSON.stringify({ alone: true }) }),
  );
});
