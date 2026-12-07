// Real web -> Nest -> PostgreSQL smoke test. Creates a fresh synthetic tenant only.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, createWriteStream, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcrypt";
import { StockService } from "../../apps/api/dist/src/inventory/stock/stock.service.js";

// Owner/manager queue (UI1 #205) and the other roles' daily-work card.
const QUEUE_HEADING = /^(To do at this branch|Today’s priorities)$/;

const MODULE_FILTER_LABELS = {
  purchasing: "Purchasing",
  transfers: "Transfers",
  returns: "Supplier returns",
  stocktakes: "Stocktakes",
  counter: "Counter",
  inventory: "Stock safety",
};

/** Phase-2 non-v6 queue: table rows in [data-testid=daily-work-queue]. */
async function waitForDailyWorkRowCount(workQueue, count) {
  const rows = workQueue.locator('[data-testid="daily-work-item-row"]');
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if ((await rows.count()) === count) return;
    await delay(100);
  }
  assert.equal(
    await rows.count(),
    count,
    "daily work row count in phase-2 queue",
  );
}

if (
  process.env.DASHBOARD_BROWSER_TEST_ACK !== "ephemeral-database" ||
  !process.env.DATABASE_URL
) {
  throw new Error(
    "Requires DASHBOARD_BROWSER_TEST_ACK=ephemeral-database and a disposable migrated DATABASE_URL",
  );
}
const repo = resolve(import.meta.dirname, "../..");
const out = resolve(
  process.env.DASHBOARD_SCREENSHOT_DIR ??
    resolve(repo, "test-results/dashboard"),
);
mkdirSync(out, { recursive: true });
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const suffix = randomUUID().slice(0, 8),
  password = "QA-" + randomUUID();
const roles = ["owner", "manager", "pharmacist", "cashier", "inventory_clerk"];
const users = {};
const children = [];
let browser;
function start(args, cwd, name, extra = {}) {
  const stream = createWriteStream(resolve(out, name + ".log"));
  const child = spawn(process.execPath, args, {
    cwd,
    env: { ...process.env, ...extra },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(stream);
  child.stderr.pipe(stream);
  children.push(child);
  return child;
}
async function waitFor(url) {
  for (let n = 0; n < 120; n++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await delay(500);
  }
  throw new Error("Server unavailable: " + url);
}
async function seed() {
  const tenant = await prisma.tenant.create({
    data: {
      code: "dashboard-qa-" + suffix,
      legalName: "Dashboard QA Pharmacy",
      displayName: "Dashboard QA Pharmacy",
      complianceRegion: "LK",
      timezone: "Asia/Colombo",
    },
  });
  const tenantId = tenant.id;
  const branches = [];
  for (const [code, name] of [
    ["MAIN", "Colombo Central"],
    ["KANDY", "Kandy Central"],
  ])
    branches.push(
      await prisma.branch.create({
        data: { tenantId, code, name, timezone: "Asia/Colombo" },
      }),
    );
  const [main, other] = branches;
  const hash = await bcrypt.hash(password, 10);
  for (const role of roles) {
    users[role] = await prisma.appUser.create({
      data: {
        tenantId,
        email: `${role}-${suffix}@example.test`,
        fullName:
          role === "inventory_clerk"
            ? "Demo Stock Clerk"
            : "Demo " + role[0].toUpperCase() + role.slice(1),
        passwordHash: hash,
      },
    });
    await prisma.tenantMembership.create({
      data: { tenantId, userId: users[role].id },
    });
    for (const branch of branches)
      await prisma.userBranchRole.create({
        data: { tenantId, userId: users[role].id, branchId: branch.id, role },
      });
  }
  await prisma.tenantSettings.create({
    data: { tenantId, selfApprovalRoleKeys: ["owner"] },
  });
  const supplier = await prisma.supplier.create({
    data: { tenantId, code: "QA-SUP", name: "Demo Medical Supplies" },
  });
  const products = [];
  for (const [sku, name, qty, days] of [
    ["PARA", "Paracetamol 500 mg", 90, 365],
    ["AMOX", "Amoxicillin 250 mg", 6, 20],
    ["EXP", "Expiry review example", 12, -2],
  ]) {
    const product = await prisma.product.create({
      data: { tenantId, sku, name, rangeStatus: "RANGED", reorderLevel: 10 },
    });
    products.push(product);
    const batch = await prisma.batch.create({
      data: {
        tenantId,
        branchId: main.id,
        productId: product.id,
        batchNo: "QA-" + sku,
        expiryDate: new Date(Date.now() + days * 86400000),
        costPrice: 15,
        sellingPrice: 25,
      },
    });
    await prisma.$transaction((tx) =>
      new StockService().receive(
        tx,
        {
          tenantId,
          branchId: main.id,
          userId: users.inventory_clerk.id,
          referenceType: "dashboard_qa",
          referenceId: tenantId,
        },
        [
          {
            productId: product.id,
            batchId: batch.id,
            qty,
            movementType: "opening_stock",
          },
        ],
      ),
    );
  }
  const today = new Date(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Colombo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date()) + "T00:00:00Z",
  );
  const orders = [];
  for (let n = 0; n < 14; n++)
    orders.push(
      await prisma.purchaseOrder.create({
        data: {
          tenantId,
          branchId: main.id,
          supplierId: supplier.id,
          poNumber: `PO-QA-${String(n + 1).padStart(4, "0")}`,
          status: "pending_approval",
          createdBy: n === 1 ? users.manager.id : users.inventory_clerk.id,
          expectedOn: new Date(today.getTime() + (n === 0 ? -2 : 3) * 86400000),
          items: {
            create: {
              tenantId,
              productId: products[0].id,
              orderedQty: 40,
              unitCost: 15,
            },
          },
        },
      }),
    );
  await prisma.purchaseOrder.create({
    data: {
      tenantId,
      branchId: main.id,
      supplierId: supplier.id,
      poNumber: "PO-QA-RECEIVING",
      status: "issued",
      createdBy: users.owner.id,
      expectedOn: today,
      items: {
        create: {
          tenantId,
          productId: products[0].id,
          orderedQty: 30,
          unitCost: 15,
        },
      },
    },
  });
  await prisma.purchaseOrder.create({
    data: {
      tenantId,
      branchId: other.id,
      supplierId: supplier.id,
      poNumber: "PO-KANDY-ONLY",
      status: "pending_approval",
      createdBy: users.inventory_clerk.id,
    },
  });
  const count = await prisma.stocktake.create({
    data: {
      tenantId,
      branchId: main.id,
      stocktakeNumber: "ST-QA-0086",
      status: "counting",
      scope: "cycle",
      countedBy: users.inventory_clerk.id,
      reviewerId: users.manager.id,
      title: "Evening shelf count",
      areaLabel: "Aisle B",
    },
  });
  await prisma.stocktakeAssignment.create({
    data: { tenantId, stocktakeId: count.id, userId: users.inventory_clerk.id },
  });
  for (const role of ["cashier", "pharmacist"])
    await prisma.heldSale.create({
      data: {
        tenantId,
        branchId: main.id,
        holdRef: role === "cashier" ? "HOLD-QA-0062" : "HOLD-QA-0063",
        label: "Demo counter hold",
        heldBy: users[role].id,
        itemCount: 2,
        total: 450,
        payload: { items: [], meta: { needsPharmacist: role === "cashier" } },
        createdAt: new Date(Date.now() - 25 * 60000),
      },
    });
  for (const [number, from, to, status] of [
    ["TR-QA-0214", other, main, "in_transit"],
    ["TR-QA-0215", main, other, "approved"],
  ])
    await prisma.transfer.create({
      data: {
        tenantId,
        fromBranchId: from.id,
        toBranchId: to.id,
        transferNumber: number,
        status,
        requestedBy: users.inventory_clerk.id,
        approvedBy: users.manager.id,
        expectedOn: today,
        items: { create: { tenantId, productId: products[0].id, qty: 4 } },
      },
    });
  for (let n = 0; n < 65; n++)
    await prisma.sale.create({
      data: {
        tenantId,
        branchId: main.id,
        invoiceNo: "QA-SALE-" + n,
        subtotal: 250,
        grandTotal: 250,
        soldBy: users.cashier.id,
        soldAt: new Date(),
        payments: {
          create: { tenantId, method: n % 2 ? "cash" : "card", amount: 250 },
        },
      },
    });
  return { tenantId, main, other, orders };
}
async function queueData(page, filter = "all", category = "", pageSize) {
  const params = new URLSearchParams({ filter, page: "1" });
  if (category) params.set("category", category);
  if (pageSize) params.set("pageSize", String(pageSize));
  const response = await page.request.get(
    `http://localhost:3000/api/v1/dashboard/work?${params}`,
    { headers: { "x-branch-id": fixture.main.id } },
  );
  assert.equal(response.status(), 200, await response.text());
  return response.json();
}
let fixture;
const results = [];
try {
  fixture = await seed();
  const env = {
    PORT: "3001",
    WEB_ORIGINS: "http://localhost:3000",
    JWT_ACCESS_SECRET: "qa-" + randomUUID(),
    JWT_REFRESH_SECRET: "qa-" + randomUUID(),
    JWT_ONBOARDING_SECRET: "qa-" + randomUUID(),
    EMAIL_DELIVERY_MODE: "console",
    COOKIE_SECURE: "false",
    NEXT_TELEMETRY_DISABLED: "1",
    STRUCTURED_HTTP_LOG: "true",
  };
  start(["dist/src/main.js"], resolve(repo, "apps/api"), "api", env);
  start(
    [
      resolve(repo, "node_modules/next/dist/bin/next"),
      "start",
      "-p",
      "3000",
      "--hostname",
      "127.0.0.1",
    ],
    resolve(repo, "apps/web"),
    "web",
    env,
  );
  await waitFor("http://127.0.0.1:3001/api/v1/health");
  await waitFor("http://localhost:3000/login");
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DASHBOARD_CHROMIUM_PATH
      ? {
          executablePath: process.env.DASHBOARD_CHROMIUM_PATH,
          args: ["--no-sandbox", "--disable-dev-shm-usage"],
        }
      : {}),
  });
  for (const role of roles) {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 1100 },
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [],
      failures = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.url().includes("/api/v1/") && r.status() >= 500)
        failures.push({ path: new URL(r.url()).pathname, status: r.status() });
    });
    await page.goto("http://localhost:3000/login");
    await page.getByLabel("Email", { exact: true }).fill(users[role].email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("heading", { name: QUEUE_HEADING })
      .waitFor({ timeout: 30000 });
    const v6Queue = role === "owner" || role === "manager";
    if (v6Queue) {
      await page
        .getByRole("status", { name: "Loading priorities" })
        .waitFor({ state: "hidden", timeout: 30000 })
        .catch(() => {});
    } else {
      await page
        .getByText("Loading your priorities…", { exact: true })
        .waitFor({ state: "hidden" });
    }
    await page
      .getByText("Loading dashboard metrics…", { exact: true })
      .waitFor({ state: "hidden", timeout: 30000 });
    const queue = page
      .locator("section")
      .filter({
        has: page.getByRole("heading", { name: QUEUE_HEADING }),
      })
      .first();
    const workQueue = v6Queue ? null : page.getByTestId("daily-work-queue");
    // Daily work UI (v6 and phase-2) both use WORK_PAGE_SIZE (8).
    const workPageSize = 8;
    const data = await queueData(page, "all", "", workPageSize);
    assert.ok(data.total > 0, role + " needs seeded work");
  async function clickQueueFilter(label) {
    const tab = queue.getByRole("tab", { name: new RegExp("^" + label) });
    if (await tab.count()) {
      await tab.click();
      return;
    }
    await queue
      .getByRole("button", { name: new RegExp("^" + label) })
      .click();
  }
    const filterCases = v6Queue
      ? [
          ...((data.counts?.approvals ?? 0) > 0
            ? [["approvals", "Needs my decision"]]
            : []),
          ...((data.counts?.counter ?? 0) > 0
            ? [["counter", "At the counter"]]
            : []),
          ["all", "All"],
        ]
      : [
          ["mine", "My work"],
          ["approvals", "Needs my decision"],
          ["overdue", "Overdue"],
          ["all", "All work"],
        ];
    for (const [filter, label] of filterCases) {
      let d;
      if (v6Queue) {
        await clickQueueFilter(label);
        await page.waitForTimeout(400);
        d = await queueData(page, filter, "", workPageSize);
      } else {
        const response = page.waitForResponse(
          (r) =>
            r.url().includes("/dashboard/work?") &&
            new URL(r.url()).searchParams.get("filter") === filter,
        );
        await clickQueueFilter(label);
        const r = await response;
        assert.equal(r.status(), 200);
        d = await r.json();
        await waitForDailyWorkRowCount(workQueue, d.items.length);
      }
      assert.equal(d.total, d.counts[filter], role + " " + filter);
    }
    let stockChipTested = false;
    if (v6Queue) {
      const lowApi = await page.request
        .get(
          "http://localhost:3000/api/v1/inventory/stock-by-product?ledgerOnly=1&status=low&take=200",
          { headers: { "x-branch-id": fixture.main.id } },
        )
        .then((r) => r.json());
      const lowCount = lowApi.items?.length ?? 0;
      const lowTab = queue.getByRole("tab", { name: /^Low stock/ });
      if (lowCount > 0 && (await lowTab.count())) {
        stockChipTested = true;
        const expectedChip = lowCount >= 200 ? "200+" : String(lowCount);
        assert.match(
          (await lowTab.innerText()).replace(/\s+/g, " "),
          new RegExp(expectedChip.replace("+", "\\+") + "\\s*$"),
          role + " low stock chip matches API list",
        );
        await lowTab.click();
        await page.waitForTimeout(600);
        const rows = queue.getByRole("link", { name: /^Open$/ });
        const pageSize = workPageSize;
        assert.equal(
          await rows.count(),
          Math.min(lowCount, pageSize),
          role + " low stock first page",
        );
        if (lowCount > pageSize) {
          await queue.getByRole("button", { name: /^Next/ }).click();
          await page.waitForTimeout(400);
          assert.equal(
            await rows.count(),
            lowCount - pageSize,
            role + " low stock second page",
          );
          await queue.getByRole("button", { name: /^Previous/ }).click();
        }
      }
    }
    let categoryTested = false;
    const paginated = await queueData(
      page,
      "all",
      "",
      workPageSize,
    );
    const listPageSize = paginated.pageSize ?? workPageSize;
    const hasSecondPage = Math.ceil(paginated.total / listPageSize) > 1;
    const nextBtn = queue.getByRole("button", { name: /Next/ });
    let paginationTested = false;
    if (hasSecondPage && (await nextBtn.isEnabled())) {
      paginationTested = true;
      const activeFilter = "all";
      await nextBtn.click();
      await page.waitForTimeout(500);
      const second = await page.request
        .get(
          `http://localhost:3000/api/v1/dashboard/work?filter=${activeFilter}&page=2&pageSize=${listPageSize}`,
          { headers: { "x-branch-id": fixture.main.id } },
        )
        .then((r) => r.json());
      assert.ok(
        second.items.every((i) => !paginated.items.some((j) => i.id === j.id)),
      );
      await queue.getByRole("button", { name: /Previous/ }).click();
      if (!v6Queue) {
        await waitForDailyWorkRowCount(workQueue, paginated.items.length);
      }
    }
    if (!v6Queue) {
      const full = await queueData(page, "all", "", 100);
      const byCategory = full.items.reduce((acc, item) => {
        acc[item.category] = (acc[item.category] ?? 0) + 1;
        return acc;
      }, /** @type {Record<string, number>} */ ({}));
      const moduleKey = Object.keys(byCategory).find(
        (cat) => byCategory[cat] > 0 && byCategory[cat] < full.items.length,
      );
      if (moduleKey) {
        const moduleLabel = MODULE_FILTER_LABELS[moduleKey] ?? moduleKey;
        const moduleRowCount = byCategory[moduleKey];
        const loadAll = page.waitForResponse(
          (r) =>
            r.url().includes("/dashboard/work?") &&
            new URL(r.url()).searchParams.get("pageSize") === "100",
        );
        await workQueue.getByRole("button", { name: "Filters", exact: true }).click();
        let panel = page.getByRole("dialog", { name: "Filters" });
        const moduleSelect = panel
          .getByRole("group", { name: "Module" })
          .locator("select");
        await moduleSelect.selectOption({ value: moduleKey });
        await panel.getByRole("button", { name: "Apply", exact: true }).click();
        await loadAll;
        await waitForDailyWorkRowCount(workQueue, moduleRowCount);
        const rowTexts = await workQueue
          .locator('[data-testid="daily-work-item-row"]')
          .allTextContents();
        assert.equal(rowTexts.length, moduleRowCount, role + " module row count");
        assert.ok(
          rowTexts.every((text) => text.includes(moduleLabel)),
          role + " module rows show " + moduleKey + " tasks",
        );
        await workQueue.getByRole("button", { name: "Filters", exact: true }).click();
        panel = page.getByRole("dialog", { name: "Filters" });
        await panel.getByRole("button", { name: "Clear", exact: true }).click();
        await panel.getByRole("button", { name: "Apply", exact: true }).click();
        const restored = await queueData(page, "all", "", workPageSize);
        await waitForDailyWorkRowCount(workQueue, restored.items.length);
        categoryTested = true;
      } else {
        // Roles with one category of work (the seeded pharmacist and cashier) have no subset to
        // filter to. The check after the loop makes sure some role still ran it.
        console.log(
          role +
            " module-filter smoke skipped: no single category with 0 < count < full queue length",
        );
      }
    }
    if (v6Queue) {
      // UI1 #205: the owner/manager toolbar is Refresh and Customise only.
      await page
        .getByRole("button", { name: "Customise", exact: true })
        .waitFor({ timeout: 5000 });
      assert.equal(
        await page.getByRole("button", { name: /^Shortcuts/ }).count(),
        0,
        role + " has no shortcuts menu",
      );
    }
    if (role === "owner") {
      await page.goto("http://localhost:3000/dashboard?work=branches");
      const scopeLoad = page.waitForResponse((r) =>
        r.url().includes("/dashboard/work?") &&
        new URL(r.url()).searchParams.get("scope") === "branches",
      );
      await page
        .getByRole("heading", { name: "Keep your business moving" })
        .waitFor({ timeout: 30000 });
      assert.equal((await (await scopeLoad).json()).scope, "branches");
      await page.getByRole("link", { name: "Dashboard", exact: true }).click();
      await page.waitForURL((url) => !url.search.includes("work=branches"));
      await page
        .getByRole("heading", { name: /To do at this branch/ })
        .waitFor({ timeout: 15000 });
      await page.goto("http://localhost:3000/dashboard?work=branches");
      await page
        .getByRole("heading", { name: "Keep your business moving" })
        .waitFor({ timeout: 15000 });
      // The top-bar switch (#227) is named "Branch: <name>. Switch branch";
      // its menu items are the bare branch names.
      await page
        .getByRole("button", {
          name: "Branch: Colombo Central. Switch branch",
          exact: true,
        })
        .click();
      const changed = page.waitForResponse(
        (r) =>
          r.url().includes("/dashboard/work?") &&
          r.request().headers()["x-branch-id"] === fixture.other.id,
      );
      await page
        .getByRole("button", { name: "Kandy Central", exact: true })
        .click();
      await page.waitForURL((url) => !url.search.includes("work=branches"), {
        timeout: 15000,
      });
      assert.ok(
        !page.url().includes("work=branches"),
        "branch pick returns to active-branch daily work",
      );
      const otherWork = await (await changed).json();
      assert.deepEqual(
        otherWork.items.map((i) => i.reference),
        ["PO-KANDY-ONLY"],
      );
      await page
        .getByRole("button", {
          name: "Branch: Kandy Central. Switch branch",
          exact: true,
        })
        .click();
      const restored = page.waitForResponse(
        (r) =>
          r.url().includes("/dashboard/work?") &&
          r.request().headers()["x-branch-id"] === fixture.main.id,
      );
      await page
        .getByRole("button", { name: "Colombo Central", exact: true })
        .click();
      await restored;
    }
    if (role === "cashier") {
      const metrics = await page.request.get(
        "http://localhost:3000/api/v1/dashboard/sales-metrics",
        { headers: { "x-branch-id": fixture.main.id } },
      );
      assert.equal(metrics.status(), 200);
      const sales = await metrics.json();
      assert.equal(sales.scope, "personal");
      assert.equal(sales.today.count, 65);
      assert.equal(sales.today.total, 16250);
    }
    await page.screenshot({
      path: resolve(out, role + "-desktop.png"),
      fullPage: true,
      animations: "disabled",
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      role + " desktop overflow",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(350);
    const clipped = await page
      .locator("[data-widget-key]")
      .evaluateAll((cards) =>
        cards.flatMap((card) =>
          [
            ...card.querySelectorAll(
              '[class*="overviewSubcard"], [class*="cashFlowBody"], [class*="panelFooter"]',
            ),
          ]
            .filter(
              (el) =>
                el.scrollHeight > el.clientHeight + 2 ||
                el.scrollWidth > el.clientWidth + 2,
            )
            .map((el) => ({
              widget: card.getAttribute("data-widget-key"),
              element: el.className,
              height: el.clientHeight,
              scrollHeight: el.scrollHeight,
              width: el.clientWidth,
              scrollWidth: el.scrollWidth,
            })),
        ),
      );
    assert.deepEqual(clipped, [], role + " clipped chart/footer content");
    await page.screenshot({
      path: resolve(out, role + "-mobile.png"),
      fullPage: true,
      animations: "disabled",
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      role + " mobile overflow",
    );
    if (role === "owner")
      await queue.screenshot({
        path: resolve(out, "daily-work-mobile.png"),
        animations: "disabled",
      });
    if (role === "pharmacist") {
      await page.evaluate(() =>
        document.documentElement.setAttribute("data-theme", "dark"),
      );
      await page.screenshot({
        path: resolve(out, "pharmacist-dark.png"),
        fullPage: true,
        animations: "disabled",
      });
    }
    if (role === "manager") {
      await page.setViewportSize({ width: 1440, height: 1100 });
      if (v6Queue) {
        await clickQueueFilter("Needs my decision");
        await page.waitForTimeout(400);
        await queue
          .getByRole("link", { name: /^Review order/ })
          .first()
          .click();
      } else {
        const approvals = page.waitForResponse(
          (r) =>
            r.url().includes("/dashboard/work?") &&
            new URL(r.url()).searchParams.get("filter") === "approvals",
        );
        await clickQueueFilter("Needs my decision");
        await approvals;
        await queue
          .getByRole("link", { name: "Review order: PO-QA-0001", exact: true })
          .click();
      }
      const dialog = page.getByRole("dialog").filter({
        has: page.getByRole("heading", { name: "PO-QA-0001", exact: true }),
      });
      await dialog.waitFor();
      const approved = page.waitForResponse(
        (r) =>
          r
            .url()
            .endsWith(
              "/purchase-orders/" + fixture.orders[0].id + "/approve",
            ) && r.status() < 300,
      );
      await dialog
        .getByRole("button", { name: "Approve", exact: true })
        .click();
      await approved;
      await page.goto("http://localhost:3000/dashboard");
      await page
        .getByRole("heading", { name: QUEUE_HEADING })
        .waitFor();
      const advanced = await queueData(page, "all", "purchasing");
      assert.equal(
        advanced.items.find((i) => i.id === "po:" + fixture.orders[0].id)
          ?.status,
        "issued",
      );
      const decisions = await queueData(page, "approvals", "purchasing");
      assert.equal(
        decisions.total,
        12,
        "approved order and own blocked order are excluded",
      );
    }
    assert.deepEqual(errors, [], role + " browser errors");
    assert.deepEqual(failures, [], role + " server failures");
    results.push({
      role,
      total: data.total,
      counts: data.counts,
      filters: true,
      stockChip: stockChipTested,
      pagination: paginationTested,
      category: v6Queue ? false : categoryTested,
      desktopOverflow: false,
      mobileOverflow: false,
      chartContentFits: true,
      branchSwitch: role === "owner",
      errors,
      failures,
    });
    writeFileSync(
      resolve(out, "results.json"),
      JSON.stringify(results, null, 2),
    );
    console.log(role + " browser checks passed");
    await ctx.close();
  }
  assert.ok(
    results.some((r) => r.category),
    "the module-filter smoke ran for at least one role: " +
      JSON.stringify(results.map((r) => [r.role, r.category])),
  );
  console.log("Real dashboard browser smoke test passed for all five roles");
} catch (error) {
  if (browser) {
    for (const ctx of browser.contexts())
      for (const page of ctx.pages()) {
        await page
          .screenshot({ path: resolve(out, "failure.png"), fullPage: true })
          .catch(() => {});
        writeFileSync(
          resolve(out, "failure-body.txt"),
          await page
            .locator("body")
            .innerText()
            .catch(() => ""),
        );
      }
  }
  throw error;
} finally {
  await browser?.close();
  for (const child of children) child.kill("SIGTERM");
  await prisma.$disconnect();
}
