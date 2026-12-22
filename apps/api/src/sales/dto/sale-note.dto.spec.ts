import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { SaleNoteDto } from "./sale-note.dto";

describe("SaleNoteDto", () => {
  it("refuses a note that is only spaces", async () => {
    const errors = await validate(plainToInstance(SaleNoteDto, { body: "   " }));
    expect(errors.map((e) => e.property)).toEqual(["body"]);
  });

  it("keeps the trimmed text", async () => {
    const dto = plainToInstance(SaleNoteDto, { body: "  Change was short  " });
    await expect(validate(dto)).resolves.toEqual([]);
    expect(dto.body).toBe("Change was short");
  });
});
