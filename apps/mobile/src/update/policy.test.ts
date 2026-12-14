import { appStatusQuery, updateRequired } from "./policy";

describe("update policy (M2 Phase 4)", () => {
  it("asks for an update only below the server's minimum", () => {
    expect(updateRequired({ minimumVersion: "1.2.0" }, "1.1.9")).toBe(true);
    expect(updateRequired({ minimumVersion: "1.2.0" }, "1.2.0")).toBe(false);
    expect(updateRequired({ minimumVersion: "1.2.0" }, "1.10.0")).toBe(false);
  });

  it("lets the app carry on with no answer, no minimum or no readable version", () => {
    expect(updateRequired(undefined, "1.0.0")).toBe(false);
    expect(updateRequired({ minimumVersion: null }, "1.0.0")).toBe(false);
    expect(updateRequired({ minimumVersion: "1.2.0" }, null)).toBe(false);
  });

  it("reads the public app status without signing in", async () => {
    const get = jest.fn().mockResolvedValue({ minimumVersion: null });
    const query = appStatusQuery({ get } as never);
    await expect(query.queryFn()).resolves.toEqual({ minimumVersion: null });
    expect(get).toHaveBeenCalledWith("/mobile/app-status");
    expect(query.retry).toBe(false);
  });
});
