import { ProductsController } from "./products.controller";

/** PD1 #559: a manager of one branch can't price another where they may not change prices. */
it("needs the price permission at every branch whose own price is changed, in both ways of saving it", async () => {
  const branches = [{ branchId: "managed" }, { branchId: "other" }];
  const service = { set: jest.fn(async () => ({ branches })), update: jest.fn() };
  const access = {
    resolve: jest.fn(async (_user: unknown, branchId: string) => ({
      has: (key: string) => key === "products.price" && branchId === "managed",
    })),
  };
  const controller = new ProductsController(
    service as never, {} as never, access as never, {} as never, service as never, {} as never,
    {} as never, {} as never, {} as never,
  );
  const user = { tenantId: "t", userId: "u" } as never;
  const req = { branchId: "managed" } as never;
  const at = (branchId: string) => ({ branchPrices: [{ branchId, sellingPrice: 10 }] }) as never;
  await expect(controller.setPrices(user, req, "p", at("other"))).rejects.toThrow("one of those branches");
  await expect(controller.update(user, req, "p", { prices: at("other") } as never)).rejects.toThrow("one of those branches");
  expect(service.set).not.toHaveBeenCalled();
  expect(service.update).not.toHaveBeenCalled();
  expect(await controller.setPrices(user, req, "p", at("managed"))).toEqual({
    branches: [{ branchId: "managed", canPrice: true }, { branchId: "other", canPrice: false }],
  });
  await controller.update(user, req, "p", { prices: at("managed") } as never);
  expect(service.set).toHaveBeenCalledTimes(1);
  expect(service.update).toHaveBeenCalledTimes(1);
});
