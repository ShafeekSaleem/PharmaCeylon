import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { fetchRegistrations } from "../../../users/registrations/api";
import { PharmacistInCharge } from "./pharmacist-in-charge";

let keys = ["users.view"];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: keys }) }));
jest.mock("../../../users/registrations/api", () => ({ fetchRegistrations: jest.fn() }));
const anjali = { id: "r1", fullName: "Anjali Fernando", slmcNumber: "PH-10021", status: "current", accountActive: true };
const changed = jest.fn();

function Field({ name = "", slmcNumber = "" }) {
  const [value, setValue] = useState({ name, slmcNumber });
  return (
    <PharmacistInCharge value={value} disabled={false} onChange={(next) => { changed(next); setValue(next); }} />
  );
}

beforeEach(() => {
  keys = ["users.view"];
  changed.mockReset();
  jest.mocked(fetchRegistrations).mockResolvedValue([anjali, { ...anjali, id: "r2", fullName: "Lapsed", status: "expired" }] as never);
});

it("fills the name and number together from a current registration", async () => {
  render(<Field />);
  await screen.findByRole("option", { name: "Anjali Fernando · SLMC PH-10021" });
  expect(screen.queryByRole("option", { name: /Lapsed/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Pharmacist in charge"), { target: { value: "r1" } });
  expect(changed).toHaveBeenCalledWith({ name: "Anjali Fernando", slmcNumber: "PH-10021" });
  expect(screen.getByText("SLMC PH-10021, from their registration")).toBeInTheDocument();
});

it("keeps a name typed in before, and says it has no registration", async () => {
  render(<Field name="K. Perera" slmcNumber="999" />);
  await screen.findByRole("option", { name: "K. Perera (not registered)" });
  expect(screen.getByText(/K\. Perera \(SLMC 999\) has no current registration on record/)).toBeInTheDocument();
  expect(changed).not.toHaveBeenCalled();
});

it("leaves the fields to type in when nobody is registered or the list can't be seen", async () => {
  keys = [];
  render(<Field name="K. Perera" />);
  expect(screen.getByLabelText("Pharmacist in charge")).toHaveValue("K. Perera");
  expect(screen.getByLabelText("SLMC number")).toBeInTheDocument();
});
