import { collectedMoneyWorkSource, saleIncidentWorkSource } from "./sales-recovery-work-sources";

const TENANT = "00000000-0000-4000-8000-000000000001";
const BRANCH = "00000000-0000-4000-8000-000000000002";

describe("sales recovery work sources", () => {
  it("keeps the Daily work age window by default", () => {
    expect(collectedMoneyWorkSource(TENANT, BRANCH).sql).toContain("interval '1 day'");
    expect(saleIncidentWorkSource(TENANT, BRANCH).sql).toContain("interval '1 day'");
  });

  it("drops it for Needs a look, so old unresolved records stay listed", () => {
    expect(collectedMoneyWorkSource(TENANT, BRANCH, { fresh: false }).sql).not.toContain("interval");
    expect(saleIncidentWorkSource(TENANT, BRANCH, { fresh: false }).sql).not.toContain("interval");
  });
});
