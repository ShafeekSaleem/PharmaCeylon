import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@/lib/api-error";
import { createPrescription, listPrescriptionCosigners } from "../services/pos-api";
import { PosPrescriptionModal } from "./pos-prescription-modal";

jest.mock("../services/pos-api", () => ({
  searchPrescriptions: jest.fn(async () => []),
  createPrescription: jest.fn(),
  listPrescriptionCosigners: jest.fn(async () => [
    { id: "ph-1", fullName: "Dilini F.", email: "d@x.lk", hasPosPin: true, roles: ["pharmacist"] },
  ]),
}));

const create = createPrescription as jest.Mock;

function renderModal() {
  const onSelect = jest.fn();
  const onError = jest.fn();
  render(
    <PosPrescriptionModal open selectedId={null} customer={null} canCreate onClose={jest.fn()} onSelect={onSelect}
      onError={onError} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /New prescription/ }));
  const [patient, doctor] = screen.getAllByRole("textbox");
  fireEvent.change(patient!, { target: { value: "Nimal Perera" } });
  fireEvent.change(doctor!, { target: { value: "Dr Silva" } });
  return { onSelect, onError };
}

describe("recording a prescription on the web (#295)", () => {
  beforeEach(() => create.mockReset());

  it("records with the recorder's own registration when they hold one", async () => {
    create.mockResolvedValue({ id: "rx-1" });
    const { onSelect } = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Record prescription/ }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ id: "rx-1" }));
    expect(create.mock.calls[0][0]).not.toHaveProperty("pharmacistApproval");
  });

  it("asks a registered pharmacist for their PIN when the recorder isn't registered, then records", async () => {
    create
      .mockRejectedValueOnce(new ApiError("no registration", 403, { code: "RECORDER_NOT_QUALIFIED" }))
      .mockResolvedValueOnce({ id: "rx-2" });
    const { onSelect, onError } = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Record prescription/ }));
    expect(await screen.findByText("Pharmacist check")).toBeInTheDocument();
    await waitFor(() => expect(listPrescriptionCosigners).toHaveBeenCalled());
    expect(onError).not.toHaveBeenCalled();
    fireEvent.change(await screen.findByPlaceholderText("Password/PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: /Check & record/ }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ id: "rx-2" }));
    expect(create.mock.calls[1][0]).toMatchObject({
      patientName: "Nimal Perera",
      pharmacistApproval: { approverUserId: "ph-1", pin: "1234" },
    });
  });

  it("shows any other refusal as an error", async () => {
    create.mockRejectedValue(new ApiError("Prescription RX-1 already exists", 400, {}));
    const { onError } = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Record prescription/ }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("Prescription RX-1 already exists"));
    expect(screen.queryByText("Pharmacist check")).not.toBeInTheDocument();
  });
});
