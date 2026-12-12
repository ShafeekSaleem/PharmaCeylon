import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { REJECT_REASON_MAX, RejectReasonDto, rejectReason } from "./reject-reason.dto";

function parse(body: unknown) {
  const dto = plainToInstance(RejectReasonDto, body);
  return { dto, errors: validateSync(dto) };
}

describe("RejectReasonDto (M2 #398 Phase 3)", () => {
  it("takes no body: a reason is optional", () => {
    expect(parse({}).errors).toEqual([]);
    expect(rejectReason(parse({}).dto)).toBeNull();
    expect(rejectReason(undefined)).toBeNull();
  });

  it("trims the reason and treats blank as none", () => {
    expect(rejectReason(parse({ reason: "  Not needed  " }).dto)).toBe("Not needed");
    expect(rejectReason(parse({ reason: "   " }).dto)).toBeNull();
  });

  it("refuses a reason that is too long or not text", () => {
    expect(parse({ reason: "x".repeat(REJECT_REASON_MAX + 1) }).errors).not.toEqual([]);
    expect(parse({ reason: 42 }).errors).not.toEqual([]);
  });
});
