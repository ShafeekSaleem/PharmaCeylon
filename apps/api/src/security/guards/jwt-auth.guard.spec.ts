import { ForbiddenException, type ExecutionContext, type Type } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { COUNTER_BOUNDARY_MESSAGES } from "@pharmaceylon/shared";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { ACCESS_COOKIE } from "../../auth/cookies";
import { CustomersController } from "../../customers/customers.controller";
import { InventoryController } from "../../inventory/inventory.controller";
import { ProductImportController } from "../../product-import/product-import.controller";
import { PurchasingController } from "../../purchasing/purchasing.controller";
import { ReturnsController } from "../../returns/returns.controller";
import { RefundRequestsController } from "../../sales/refund-requests.controller";
import { SalesController } from "../../sales/sales.controller";
import { StocktakesController } from "../../stocktakes/stocktakes.controller";
import { TransfersController } from "../../transfers/transfers.controller";
import { COUNTER_WORK_KEY, CounterWork } from "../decorators/counter-work.decorator";
import { JwtAuthGuard } from "./jwt-auth.guard";

class FixtureController {
  @CounterWork()
  postStock() {
    return null;
  }

  readStock() {
    return null;
  }
}

const USER_CONTEXT = {
  userId: "u1",
  tenantId: "t1",
  email: "owner@example.com",
  fullName: "Owner",
  branchRoles: [],
  isActive: true,
  tokenVersion: 3,
};

function contextFor(
  controller: Type<unknown>,
  handler: string,
  headers: Record<string, string> = { authorization: "Bearer token" },
) {
  const request: Record<string, unknown> = { headers, cookies: {} };
  const context = {
    getHandler: () => (controller.prototype as Record<string, unknown>)[handler],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

function guardWith(payload: Record<string, unknown>) {
  const jwt = { verifyAsync: jest.fn().mockResolvedValue(payload) };
  const config = { getOrThrow: jest.fn().mockReturnValue("secret") };
  const userContext = {
    load: jest.fn().mockResolvedValue(USER_CONTEXT),
    openCounterSession: jest.fn().mockResolvedValue({ branchId: "b1" }),
  };
  return new JwtAuthGuard(jwt as never, config as never, new Reflector(), userContext as never);
}

const PHONE_PAYLOAD = {
  sub: "u1",
  tenantId: "t1",
  tokenVersion: 3,
  type: "access",
  client: "phone",
};

describe("JwtAuthGuard and the phone app (M2 #398 Phase 3, D6)", () => {
  it("refuses a phone session on a counter job with TERMINAL_REQUIRED", async () => {
    const { context } = contextFor(FixtureController, "postStock");
    const attempt = guardWith(PHONE_PAYLOAD).canActivate(context);
    await expect(attempt).rejects.toBeInstanceOf(ForbiddenException);
    await expect(attempt).rejects.toMatchObject({
      response: { code: "TERMINAL_REQUIRED", message: COUNTER_BOUNDARY_MESSAGES.TERMINAL_REQUIRED },
    });
  });

  it("lets a phone session read, and marks it as the phone", async () => {
    const { context, request } = contextFor(FixtureController, "readStock");
    await expect(guardWith(PHONE_PAYLOAD).canActivate(context)).resolves.toBe(true);
    expect(request.user).toMatchObject({ userId: "u1", authMethod: "bearer", client: "phone" });
  });

  it("leaves other bearer logins (scripts, older phone tokens) alone on counter jobs", async () => {
    const { context, request } = contextFor(FixtureController, "postStock");
    const { client: _client, ...plain } = PHONE_PAYLOAD;
    await expect(guardWith(plain).canActivate(context)).resolves.toBe(true);
    expect(request.user).not.toHaveProperty("client");
  });

  it("leaves browser logins alone on counter jobs", async () => {
    const { context } = contextFor(FixtureController, "postStock", { cookie: "x" });
    (context.switchToHttp().getRequest() as { cookies: Record<string, string> }).cookies = {
      [ACCESS_COOKIE]: "token",
    };
    const { client: _client, ...plain } = PHONE_PAYLOAD;
    await expect(guardWith(plain).canActivate(context)).resolves.toBe(true);
  });
});

/**
 * Every counter job the back office exposes. A phone session is refused on each, so the phone
 * can't sell, refund money, receive, post stock or take payments however its role is set (D6).
 * Adding or removing a mark changes this list on purpose.
 */
const COUNTER_JOBS = [
  "POST /customers/:id/payments",
  "POST /customers/:id/payments/:paymentId/void",
  "POST /inventory/adjustments",
  "POST /inventory/held-adjustments/:id/post",
  "POST /products/import/:importId/stock/post",
  "POST /products/import/:importId/undo",
  "POST /products/import/:importId/undo-stock",
  "POST /purchasing/held-deliveries/:id/post",
  "POST /purchasing/prepared-receipts/:id/post",
  "POST /purchasing/purchase-orders/receive",
  "POST /returns/:id/complete",
  "POST /sales/:id/refund",
  "POST /sales/:id/void",
  "POST /sales/checkout",
  "POST /sales/checkout/resolve",
  "POST /sales/holds",
  "POST /sales/holds/:id/recall",
  "POST /sales/refund-requests/:id/execute",
  "POST /stocktakes/:id/post",
  "POST /transfers/:id/receive",
  "POST /transfers/:id/ship",
].sort();

const CONTROLLERS: Type<unknown>[] = [
  CustomersController,
  InventoryController,
  ProductImportController,
  PurchasingController,
  ReturnsController,
  RefundRequestsController,
  SalesController,
  StocktakesController,
  TransfersController,
];

function routesOf(controller: Type<unknown>) {
  const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? "").replace(/^\/|\/$/g, "");
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== "constructor" && typeof proto[name] === "function")
    .flatMap((name) => {
      const handler = proto[name] as object;
      const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
      if (path === undefined) return [];
      const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
      const route = `${method} /${[base, path.replace(/^\//, "")].filter(Boolean).join("/")}`;
      return [
        {
          controller,
          name,
          route,
          counterWork: Reflect.getMetadata(COUNTER_WORK_KEY, handler) === true,
        },
      ];
    });
}

describe("counter jobs refuse the phone app (M2 #398 Phase 3)", () => {
  const routes = CONTROLLERS.flatMap(routesOf);
  const marked = routes.filter((r) => r.counterWork);

  it("marks exactly the counter jobs", () => {
    expect(marked.map((r) => r.route).sort()).toEqual(COUNTER_JOBS);
  });

  it.each(COUNTER_JOBS)("refuses a phone session on %s", async (route) => {
    const target = marked.find((r) => r.route === route);
    expect(target).toBeDefined();
    const { context } = contextFor(target!.controller, target!.name);
    await expect(guardWith(PHONE_PAYLOAD).canActivate(context)).rejects.toMatchObject({
      response: { code: "TERMINAL_REQUIRED" },
    });
  });

  it("still lets the phone decide: approve and reject routes are not counter jobs", () => {
    const decisions = routes.filter((r) => /\/(approve|reject|accept|cancel)$/.test(r.route));
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.filter((r) => r.counterWork)).toEqual([]);
  });
});
