import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MyProfilePage from "./page";
import { fetchMyProfile, saveMyProfile } from "./api";
import { branchSummary, profileChanges } from "./profile-model";

jest.mock("./api", () => ({
  fetchMyProfile: jest.fn(),
  saveMyProfile: jest.fn(),
  removeMyAvatar: jest.fn(),
}));
jest.mock("@/lib/auth-client", () => ({
  fetchTenantBranches: jest.fn().mockResolvedValue([
    { id: "b-1", code: "COL", name: "Colombo — Main", city: null, timezone: "Asia/Colombo" },
    { id: "b-2", code: "KDY", name: "Kandy — Branch 2", city: null, timezone: "Asia/Colombo" },
  ]),
}));
const refreshUser = jest.fn().mockResolvedValue(undefined);
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({
    user: { id: "u-1", roles: ["cashier"], branchRoles: [{ branchId: "b-2", role: "cashier" }] },
    refreshUser,
  }),
}));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return { ...actual, PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>, ImageUpload: () => <div>photo</div> };
});

const profile = {
  id: "u-1",
  email: "kamal@example.test",
  fullName: "Kamal Silva",
  phone: null,
  avatarUrl: null,
  createdAt: "2026-03-14T08:00:00.000Z",
};

beforeEach(() => {
  (fetchMyProfile as jest.Mock).mockResolvedValue(profile);
  (saveMyProfile as jest.Mock).mockImplementation(async (input: { fullName: string; phone: string | null }) => ({
    ...profile,
    ...input,
  }));
});

describe("profile model", () => {
  it("names each changed field", () => {
    expect(profileChanges(profile, { firstName: "Kamal", lastName: "Silva", phone: "" })).toEqual([]);
    expect(profileChanges(profile, { firstName: "Kamal", lastName: "Perera", phone: "077" })).toEqual([
      "last name",
      "phone",
    ]);
  });

  it("lists branch names, or every branch for an owner", () => {
    const branches = [
      { id: "b-1", code: "C", name: "Colombo", city: null, timezone: "Asia/Colombo" },
      { id: "b-2", code: "K", name: "Kandy", city: null, timezone: "Asia/Colombo" },
    ];
    expect(branchSummary(true, [], branches)).toBe("Every branch");
    expect(branchSummary(false, [{ branchId: "b-2", role: "cashier" }], branches)).toBe("Kandy");
    expect(branchSummary(false, [{ branchId: "b-2", role: "cashier" }], null)).toBe("1 branch");
  });
});

describe("My profile page", () => {
  it("shows where you work and keeps Save disabled until something changes", async () => {
    render(<MyProfilePage />);
    expect(await screen.findByLabelText("First name")).toHaveValue("Kamal");
    expect(await screen.findByText("Kandy — Branch 2")).toBeInTheDocument();
    expect(screen.getByText("14 Mar 2026")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("names the unsaved change, discards it, and saves", async () => {
    render(<MyProfilePage />);
    const last = await screen.findByLabelText("Last name");
    fireEvent.change(last, { target: { value: "Perera" } });
    expect(screen.getByText("1 unsaved change: last name")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByLabelText("Last name")).toHaveValue("Silva");

    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "077 123 4567" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(saveMyProfile).toHaveBeenCalledWith({ fullName: "Kamal Silva", phone: "077 123 4567" }),
    );
    expect(await screen.findByText("Profile saved.")).toBeInTheDocument();
  });
});
