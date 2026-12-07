import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { DAILY_WORK_SCOPE_BRANCH_IDS_MAX } from "@pharmaceylon/shared";
import { DailyWorkQueryDto } from "./daily-work-query.dto";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("DailyWorkQueryDto branchIds", () => {
  const errors = async (query: object) =>
    (
      await validate(plainToInstance(DailyWorkQueryDto, query), {
        whitelist: true,
        forbidNonWhitelisted: true,
      })
    ).map((e) => e.property);

  it("rejects non-UUID branch ids with 400-class validation", async () => {
    expect(await errors({ branchIds: "not-a-uuid,also-bad" })).toEqual(
      expect.arrayContaining(["branchIds"]),
    );
  });

  it("rejects more than the exported branch cap", async () => {
    const ids = Array.from({ length: DAILY_WORK_SCOPE_BRANCH_IDS_MAX + 1 }, (_, i) => uuid(i + 1));
    expect(await errors({ branchIds: ids.join(",") })).toEqual(
      expect.arrayContaining(["branchIds"]),
    );
  });

  it("accepts a bounded UUID list", async () => {
    expect(await errors({ branchIds: `${uuid(1)},${uuid(2)}` })).toEqual([]);
  });
});
describe("DailyWorkQueryDto overview filters (W11 #145)", () => {
  const parsed = (query: object) => plainToInstance(DailyWorkQueryDto, query);
  const errors = async (query: object) =>
    (await validate(parsed(query), { whitelist: true, forbidNonWhitelisted: true })).map(
      (e) => e.property,
    );

  it("accepts comma lists and repeated params", async () => {
    expect(await errors({ modules: "purchasing,transfers", stages: ["ready", "blocked"] })).toEqual([]);
    expect(parsed({ urgencies: ["overdue", "due_today"] }).urgencies).toEqual(["overdue", "due_today"]);
    expect(parsed({ modules: "purchasing, transfers" }).modules).toEqual(["purchasing", "transfers"]);
  });

  it("rejects unknown values", async () => {
    expect(await errors({ modules: "pharmacy" })).toEqual(["modules"]);
    expect(await errors({ stages: "done" })).toEqual(["stages"]);
    expect(await errors({ urgencies: "soon" })).toEqual(["urgencies"]);
  });
});
