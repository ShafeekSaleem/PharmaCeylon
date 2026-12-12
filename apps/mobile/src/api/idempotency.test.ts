import { newIdempotencyKey } from "./idempotency";

jest.mock("expo-crypto", () => ({
  randomUUID: () => "11111111-1111-4111-8111-111111111111",
}));

it("builds keys from the platform's secure UUID", () => {
  expect(newIdempotencyKey("refund_approve", "r1")).toBe(
    "refund_approve-r1-11111111-1111-4111-8111-111111111111",
  );
});
