import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { OnboardingWizard } from "./wizard";
import {
  fetchOnboardingDraft,
  saveOnboardingDraft,
} from "@/lib/onboarding-draft-client";

const push = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: jest.fn() }),
}));
jest.mock("@/lib/onboarding-draft-client", () => ({
  fetchOnboardingDraft: jest.fn(),
  saveOnboardingDraft: jest.fn(),
  completeOnboarding: jest.fn(),
  removeOnboardingLogo: jest.fn(),
}));
jest.mock("@/lib/owner-registration-client", () => ({
  fetchOwnerRegistrationStatus: jest.fn().mockResolvedValue({
    firstName: "Nadeesha",
    lastName: "Perera",
    email: "owner@example.lk",
  }),
}));
jest.mock("@/components/ui/image-upload", () => ({
  ImageUpload: () => <div>logo</div>,
}));

const draft = {
  currentStep: 3,
  businessName: "Lanka Care Pharmacy",
  branchName: "Nugegoda",
  addressLine1: "112 High Level Road",
  paymentMethods: ["cash", "card"],
  plannedCounterCount: 2,
};

beforeEach(() => {
  jest.clearAllMocks();
  (fetchOnboardingDraft as jest.Mock).mockResolvedValue({
    draft,
    nextPath: "/onboarding/preferences",
  });
  (saveOnboardingDraft as jest.Mock).mockImplementation(async (d) => ({
    draft: d,
    nextPath: "/onboarding/review",
  }));
});

describe("OnboardingWizard — How you'll sell (OB1)", () => {
  it("turns planned counters into named counters and saves the names", async () => {
    render(<OnboardingWizard step="preferences" />);
    const counters = await screen.findByRole("region", {
      name: "Counters at Nugegoda",
    });
    expect(within(counters).getByLabelText("Counter 1 name")).toHaveValue(
      "Counter 1",
    );
    fireEvent.change(within(counters).getByLabelText("Counter 1 name"), {
      target: { value: "Front counter" },
    });
    fireEvent.click(
      within(counters).getByRole("button", { name: "+ Add a counter" }),
    );
    expect(within(counters).getByLabelText("Counter 3 name")).toHaveValue(
      "Counter 3",
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Save and continue" }),
      );
    });
    expect(saveOnboardingDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        counterNames: ["Front counter", "Counter 2", "Counter 3"],
        plannedCounterCount: 3,
      }),
    );
    expect(push).toHaveBeenCalledWith("/onboarding/review");
  });

  it("refuses two counters with the same name", async () => {
    render(<OnboardingWizard step="preferences" />);
    const counters = await screen.findByRole("region", {
      name: "Counters at Nugegoda",
    });
    fireEvent.change(within(counters).getByLabelText("Counter 2 name"), {
      target: { value: "counter 1" },
    });
    expect(
      within(counters).getByText("Another counter already has this name."),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Save and continue" }),
      );
    });
    expect(
      screen.getByText("Give each counter its own name."),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps cash on and lets the owner pick what new sales start as", async () => {
    render(<OnboardingWizard step="preferences" />);
    const pay = await screen.findByRole("region", { name: "Ways to pay" });
    const cash = within(pay).getByRole("switch", { name: /Cash/ });
    expect(cash).toBeChecked();
    expect(cash).toBeDisabled();
    fireEvent.click(
      within(pay).getByRole("switch", { name: /Customer credit/ }),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Save and continue" }),
      );
    });
    expect(saveOnboardingDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentMethods: ["cash", "card", "credit"],
      }),
    );
  });
});

describe("OnboardingWizard — First branch (OB1)", () => {
  it("asks for the licence and the responsible pharmacist", async () => {
    render(<OnboardingWizard step="branch" />);
    const licence = await screen.findByRole("region", {
      name: "Licence and pharmacist",
    });
    fireEvent.change(
      within(licence).getByLabelText(/NMRA pharmacy licence number/),
      { target: { value: "PH/WP/2024/0871" } },
    );
    fireEvent.change(
      within(licence).getByLabelText(/SLMC registration number/),
      {
        target: { value: "30214" },
      },
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Save and continue" }),
      );
    });
    expect(saveOnboardingDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        pharmacyLicenceNo: "PH/WP/2024/0871",
        pharmacistSlmcNo: "30214",
      }),
    );
  });
});
