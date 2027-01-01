import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CustomerStatusDialog } from "./customer-status-dialog";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (...args: unknown[]) => apiJson(...args) }));

const customer = { id: "c1", fullName: "Gayani Silva", isActive: true };

beforeEach(() => apiJson.mockReset());

it("changes nothing until it is confirmed", async () => {
  apiJson.mockResolvedValue({});
  const onClose = jest.fn();
  const onDone = jest.fn();
  render(<CustomerStatusDialog customer={customer} onClose={onClose} onDone={onDone} />);
  expect(screen.getByRole("dialog", { name: "Deactivate this customer?" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalled();
  expect(apiJson).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(apiJson).toHaveBeenCalledWith("/customers/c1", { method: "PATCH", body: JSON.stringify({ isActive: false }) });
});

it("asks before reactivating too, and stays open with the reason when it fails", async () => {
  apiJson.mockRejectedValue(new Error("Not allowed"));
  const onDone = jest.fn();
  render(<CustomerStatusDialog customer={{ ...customer, isActive: false }} onClose={jest.fn()} onDone={onDone} />);
  fireEvent.click(screen.getByRole("button", { name: "Reactivate" }));
  expect(await screen.findByText("Not allowed")).toBeInTheDocument();
  expect(onDone).not.toHaveBeenCalled();
});
