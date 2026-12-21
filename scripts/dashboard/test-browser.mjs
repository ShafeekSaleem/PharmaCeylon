// Real web -> Nest -> PostgreSQL smoke test. Creates a fresh synthetic tenant only.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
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

async function waitForSettledCards(page) {
  const snapshot = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("main [data-widget-key]")]
        .map((cell) => {
          const frame = cell.firstElementChild?.getBoundingClientRect();
          const box = cell.getBoundingClientRect();
          return `${cell.dataset.widgetKey}:${Math.round(box.top)}:${Math.round(box.height)}:${Math.round(frame?.height ?? -1)}`;
        })
        .join("|"),
    );
  let previous = await snapshot();
  for (let n = 0; n < 20; n++) {
    await page.waitForTimeout(250);
    const next = await snapshot();
    if (next === previous) return;
    previous = next;
  }
}

/** Dec 19: prints how tall the page and each default card are at a laptop size (1440 × 900), so a
 * reviewer can check from the job log that the default dashboard fits one screen. */
async function reportFit(page, label, size = { width: 1440, height: 900 }) {
  const previous = page.viewportSize();
  await page.setViewportSize(size);
  // The fill rows settle a moment after the layout does (Dec 20).
  await page.waitForTimeout(900);
  // A resize or a branch switch re-measures the cards and the grid animates them to their new
  // heights, so read only once every card's frame and cell have stopped moving.
  await waitForSettledCards(page);
  const report = await page.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return `${Math.round(r.top + window.scrollY)}+${Math.round(r.height)}`;
    };
    const cards = [...document.querySelectorAll("main section[aria-labelledby], main [aria-label$='key figures']")]
      .map((el) => `${(el.querySelector("h2")?.textContent ?? el.getAttribute("aria-label") ?? "?").trim()}: ${box(el)}`);
    return {
      viewport: window.innerHeight,
      page: document.scrollingElement.scrollHeight,
      cards,
    };
  });
  console.log(`[fit] ${label} at ${size.width}: page ${report.page}px in a ${report.viewport}px window`);
  for (const card of report.cards) console.log(`[fit]   ${card}`);
  // Dec 20 review: every insight strip sits on its card's bottom edge, however tall the card is.
  const strips = await page.evaluate(() =>
    [...document.querySelectorAll("main [data-widget-insight]")].map((strip) => {
      const card = strip.parentElement.getBoundingClientRect();
      const box = strip.getBoundingClientRect();
      return { widget: strip.getAttribute("data-widget-insight"), gap: Math.round(card.bottom - box.bottom) };
    }),
  );
  for (const strip of strips) {
    console.log(`[strip] ${label} at ${size.width}: ${strip.widget} ${strip.gap}px above the card's bottom`);
    assert.ok(Math.abs(strip.gap) <= 2, `the ${strip.widget} insight sits on its card's bottom edge`);
  }
  // Dec 20 review: cards side by side whose heights are close share one height on a wide screen.
  if (size.width >= 1200) {
    const rows = await page.evaluate(() => {
      const byTop = new Map();
      for (const cell of document.querySelectorAll("main [data-widget-key]")) {
        const frame = cell.firstElementChild;
        if (!frame) continue;
        const r = frame.getBoundingClientRect();
        const top = Math.round(r.top);
        byTop.set(top, [...(byTop.get(top) ?? []), { key: cell.dataset.widgetKey, height: Math.round(r.height) }]);
      }
      return [...byTop.values()].filter((row) => row.length > 1);
    });
    for (const row of rows) {
      const heights = row.map((card) => card.height);
      const ratio = Math.min(...heights) / Math.max(...heights);
      console.log(`[even] ${label} at ${size.width}: ${row.map((card) => `${card.key} ${card.height}`).join(", ")}`);
      assert.ok(ratio > 0.99 || ratio < 0.85, `cards in one row within 85% of each other share a height (${row.map((card) => `${card.key} ${card.height}`).join(", ")})`);
    }
  }
  if (previous) await page.setViewportSize(previous);
}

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
  const unassigned = await prisma.branch.create({
    data: {
      tenantId,
      code: "PRIVATE",
      name: "Unassigned branch",
      timezone: "Asia/Colombo",
    },
  });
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
  const batches = [];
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
    batches.push(batch);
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
      expectedOn: today,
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
  const account = await prisma.customer.create({
    data: {
      tenantId,
      fullName: "Demo account customer",
      createdAt: new Date(today.getTime() - 30 * 86400000),
    },
  });
  const newCustomer = await prisma.customer.create({
    data: { tenantId, fullName: "Demo new customer" },
  });
  await prisma.supplierInvoice.create({
    data: {
      tenantId,
      branchId: main.id,
      supplierId: supplier.id,
      invoiceNumber: "INV-QA-001",
      invoiceDate: today,
      dueDate: new Date(today.getTime() + 7 * 86400000),
      totalAmount: 42000,
      paidAmount: 12000,
      status: "partial",
    },
  });
  const counters = [];
  for (const [index, staff] of [
    users.cashier,
    users.pharmacist,
    users.manager,
  ].entries()) {
    const openedAt = new Date(Date.now() - 2 * 3600000);
    const register = await prisma.terminalCounter.create({
      data: { tenantId, branchId: main.id, label: `Counter ${index + 1}` },
    });
    const terminal = await prisma.operationalTerminal.create({
      data: {
        tenantId,
        branchId: main.id,
        label: register.label,
        registerId: register.id,
        tillId: register.tillId,
      },
    });
    const binding = { tenantId, branchId: main.id, terminalId: terminal.id };
    const keyId = `dashboard-qa-${randomUUID()}`;
    const enrollment = await prisma.terminalEnrollment.create({
      data: {
        ...binding,
        keyId,
        publicKeyHex: randomBytes(32).toString("hex"),
        enrolledByUserId: users.owner.id,
      },
    });
    const identity = { ...binding, enrollmentId: enrollment.id, keyId };
    await prisma.terminalCheckIn.create({
      data: {
        ...identity,
        staffUserId: staff.id,
        appVersion: "1.0.0",
        lastSeenAt: new Date(Date.now() - (index === 1 ? 20 : 0) * 60000),
      },
    });
    const till = {
      registerId: register.id,
      tillId: register.tillId,
      staffUserId: staff.id,
    };
    const session = await prisma.terminalStaffSession.create({
      data: {
        ...identity,
        ...till,
        tokenVersion: staff.tokenVersion,
        openedAt,
      },
    });
    const shift = await prisma.tillShift.create({
      data: {
        ...binding,
        enrollmentId: enrollment.id,
        ...till,
        openedAt,
        id: randomUUID(),
        openedStaffSessionId: session.id,
        shiftNumber: `S-QA-${index + 1}`,
        openingCashMinor: 500000,
        openingCount: [],
      },
    });
    counters.push({
      terminalId: terminal.id,
      tillId: register.tillId,
      shiftId: shift.id,
      workSessionId: session.id,
    });
  }
  const salesByDay = [65, 54, 71, 48, 62, 79, 57];
  // "Sales today" compares with yesterday as of the same local time, so yesterday's sales sit
  // just before this time yesterday. At 14:00 they read as "No activity yesterday" whenever the
  // test runs before 14:00 in Colombo. Days before that stay at 14:00 local.
  const yesterdayLocalStart = today.getTime() - 86400000 - 5.5 * 3600000;
  const sameTimeYesterday = Date.now() - 86400000 - 60_000;
  for (const [daysAgo, count] of salesByDay.entries()) {
    const soldAt =
      daysAgo === 0
        ? new Date()
        : daysAgo === 1 && sameTimeYesterday >= yesterdayLocalStart
          ? new Date(sameTimeYesterday)
          : new Date(today.getTime() - daysAgo * 86400000 + 8.5 * 3600000);
    for (let n = 0; n < count; n++) {
      const unitPrice = daysAgo === 0 ? 25 : 18 + ((n * 7 + daysAgo) % 16);
      const amount = unitPrice * 10;
      const method =
        daysAgo > 0 && n % 23 === 0 ? "credit" : n % 3 ? "cash" : "card";
      const customerId = daysAgo === 0
        ? n % 10 === 0 ? newCustomer.id : n % 4 === 0 ? account.id : undefined
        : method === "credit" ? account.id : undefined;
      await prisma.sale.create({
        data: {
          tenantId,
          branchId: main.id,
          invoiceNo: `QA-SALE-${daysAgo}-${n}`,
          subtotal: amount,
          grandTotal: amount,
          soldAt,
          soldBy:
            daysAgo === 0 || n % 3 === 0
              ? users.cashier.id
              : n % 3 === 1
                ? users.pharmacist.id
                : users.manager.id,
          ...(daysAgo === 0 ? counters[0] : {}),
          customerId,
          items: {
            create: {
              tenantId,
              productId: products[0].id,
              batchId: batches[0].id,
              qty: 10,
              unitPrice,
              lineTotal: amount,
            },
          },
          payments: {
            create: {
              tenantId,
              method,
              amount,
              ...(daysAgo === 0 ? { shiftId: counters[0].shiftId } : {}),
            },
          },
        },
      });
    }
  }
  for (const [counter, seller, transactions] of [
    [1, users.pharmacist, 15],
    [2, users.manager, 12],
  ]) {
    for (let n = 0; n < transactions; n++) {
      const amount = (24 + (n % 5)) * 10;
      await prisma.sale.create({
        data: {
          tenantId,
          branchId: main.id,
          ...counters[counter],
          soldBy: seller.id,
          invoiceNo: `QA-COUNTER-${counter}-${n}`,
          subtotal: amount,
          grandTotal: amount,
          items: {
            create: {
              tenantId,
              productId: products[0].id,
              batchId: batches[0].id,
              qty: 10,
              unitPrice: amount / 10,
              lineTotal: amount,
            },
          },
          payments: {
            create: {
              tenantId,
              method: "card",
              amount,
              shiftId: counters[counter].shiftId,
            },
          },
        },
      });
    }
  }
  return { tenantId, main, other, orders, unassigned };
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
    const v6Queue = role === "owner" || role === "manager";
    if (v6Queue) {
      const overview = page.getByRole("region", { name: "Branch key figures" });
      await overview.getByText("92 completed sales").waitFor();
      await overview.getByText("Visits").waitFor();
      await overview.getByText(/^1 new · 1 returning · [1-9]\d* walk-in$/).waitFor();
      await overview.getByText("vs yesterday", { exact: true }).nth(1).waitFor();
      await overview.getByText("Average sale", { exact: true }).waitFor();
      await overview.getByText("Daily target", { exact: true }).waitFor();
      const stockProblems = page.getByRole("list", { name: "Stock problems" });
      await stockProblems.getByText("Out of stock", { exact: true }).waitFor();
      assert.equal(
        await stockProblems.getByRole("link", { name: /^Low stock/ }).getAttribute("href"),
        "/inventory?view=low",
      );
      assert.equal(
        await stockProblems.getByRole("link", { name: /^Expiring in 30 days/ }).getAttribute("href"),
        "/inventory/batches?nearExpiryDays=30",
      );
      const priorities = page.getByRole("region", {
        name: "Today’s priorities",
      });
      // Dec 19: the default view is four cards with no second row of tiles; counters, supplier
      // payments and deliveries are added in Customise.
      assert.equal(await page.getByRole("list", { name: "Branch signals" }).count(), 0);
      assert.equal(await page.getByRole("list", { name: "Counter status" }).count(), 0);
      assert.equal(
        await page.getByRole("heading", { name: "Supplier payments", exact: true }).count(),
        0,
      );
      const branchWork = await page.request.get(
        "http://localhost:3000/api/v1/dashboard/work?deadline=due&pageSize=4",
        {
          headers: { "x-branch-id": fixture.main.id },
        },
      );
      assert.ok(branchWork.ok(), "due work query");
      const due = await branchWork.json();
      assert.ok(due.counts.overdue >= 1 && due.dueToday >= 1);
      assert.equal(due.total, due.counts.overdue + due.dueToday);
      assert.ok(
        due.items.every(
          (item) =>
            item.overdue ||
            new Date(item.dueAt).toLocaleDateString("en-CA", {
              timeZone: due.timezone,
            }) ===
              new Date(due.asOf).toLocaleDateString("en-CA", {
                timeZone: due.timezone,
              }),
        ),
      );
      await priorities
        .getByRole("button", { name: `Due now · ${due.total}` })
        .waitFor();
      assert.equal(await page.locator("[data-fab]").count(), 0);
      const salesTrend = page.getByRole("region", {
        name: /^Sales, last (7|14|30) days$/,
      });
      await salesTrend.getByText("Previous 7 days", { exact: true }).waitFor();
      await salesTrend.locator("li[aria-label]").nth(6).waitFor();
      assert.equal(
        await salesTrend
          .locator("li[aria-label]")
          .evaluateAll(
            (rows) =>
              rows.filter((row) => row.querySelector('[data-sales-bar]'))
                .length,
          ),
        7,
      );
      await salesTrend.getByText("LKR", { exact: true }).waitFor();
      // The range picker is the app's own dropdown, not the browser's (Dec 19).
      const range = salesTrend.getByRole("button", {
        name: "Sales trend range",
      });
      const pickRange = async (label) => {
        await range.click();
        await page.getByRole("option", { name: label, exact: true }).click();
      };
      const firstDay = salesTrend.locator("li[aria-label]").first();
      // Dec 21: while the cards load, a card can grow before the grid has made room for it, and
      // for a moment it reaches under the card below. Wait for the grid to settle (no card's
      // content over another card), then go on; if it never settles, fail with where each card is.
      const overlaps = () =>
        page.evaluate(() => {
          const items = [...document.querySelectorAll("[data-widget-key]")].map((item) => {
            const cell = item.getBoundingClientRect();
            // The lowest edge of anything the card draws: a card can overflow its frame.
            const bottom = Math.max(
              cell.top,
              ...[...item.querySelectorAll("section, [role=region]")].map(
                (el) => el.getBoundingClientRect().bottom,
              ),
            );
            return {
              key: `${item.getAttribute("data-widget-key")} (measured ${item.getAttribute("data-measured")}, ${item.getAttribute("data-breakpoint") ?? ""} ${window.innerWidth}px)`,
              cell,
              bottom,
            };
          });
          const found = [];
          for (const a of items)
            for (const b of items)
              if (
                a !== b &&
                a.cell.left < b.cell.right - 1 &&
                b.cell.left < a.cell.right - 1 &&
                b.cell.top >= a.cell.top + 1 &&
                a.bottom > b.cell.top + 1
              )
                found.push(`${a.key} reaches ${Math.round(a.bottom - b.cell.top)}px under ${b.key}`);
          return {
            found,
            layout: items.map(
              (i) => `${i.key} top ${Math.round(i.cell.top)} cell ${Math.round(i.cell.height)} content ends ${Math.round(i.bottom)}`,
            ),
          };
        });
      {
        let state = await overlaps();
        const until = Date.now() + 20_000;
        while (state.found.length && Date.now() < until) {
          await delay(250);
          state = await overlaps();
        }
        if (state.found.length) for (const line of state.layout) console.log(`[layout] ${line}`);
        assert.deepEqual(state.found, [], "no dashboard card is drawn over another");
      }
      await firstDay.hover();
      const tip = firstDay.locator("[data-side]");
      await tip.waitFor({ state: "visible" });
      // The tooltip sits above the bar's value, so it never covers the bars.
      // Both boxes are read in one step: the card's insight line can load between two separate
      // reads and move the chart, which made the check fail on a layout that was correct.
      {
        const gap = await firstDay.evaluate((day) => {
          const tipBox = day.querySelector("[data-side]")?.getBoundingClientRect();
          const barBox = day.querySelector("[data-sales-bar]")?.getBoundingClientRect();
          return tipBox && barBox ? barBox.top - tipBox.bottom : null;
        });
        assert.ok(gap !== null && gap >= 0, `tooltip above the bar (gap ${gap})`);
      }
      await pickRange("Last 14 days");
      await salesTrend.locator("li[aria-label]").nth(13).waitFor();
      await salesTrend.getByText("Previous 14 days", { exact: true }).waitFor();
      await pickRange("Last 7 days");
      await salesTrend.getByText("Previous 7 days", { exact: true }).waitFor();
      assert.equal(
        await priorities.getByRole("link", { name: /Daily work/ }).count(),
        1,
      );
      assert.equal(
        await salesTrend.getByRole("link", { name: "Sales report" }).count(),
        1,
      );
      const moneyToday = page.getByRole("region", { name: "Money today" });
      await moneyToday.getByText(/LKR/, { exact: false }).first().waitFor();
      await moneyToday.getByText(/^How customers paid/).waitFor();
      await moneyToday.getByText("Customers owe you", { exact: true }).waitFor();
      await moneyToday.getByText("You owe suppliers", { exact: true }).waitFor();
      const reorder = page.getByRole("link", { name: "Reorder low stock", exact: true });
      if (await reorder.count()) {
        assert.equal(await reorder.getAttribute("href"), "/purchasing?action=suggest");
      }
      // The wide card shows the today-against-yesterday bar (Dec 20).
      assert.ok(
        await moneyToday.locator("[aria-label^='Today is']").evaluate(
          (bar) => bar.getBoundingClientRect().height >= 4,
        ),
      );
      assert.equal(
        await page.locator('[data-widget-key="owner.payment-mix"]').getByText("How customers paid", { exact: true }).count(),
        0,
      );
      await reportFit(page, `${role} Current branch`);
      await reportFit(page, `${role} Current branch`, { width: 1920, height: 960 });
      await page.screenshot({
        path: resolve(out, role + "-overview-light.png"),
        fullPage: true,
        animations: "disabled",
      });
      await page.getByRole("button", { name: "Switch to dark theme" }).click();
      await page.mouse.move(8, 8);
      await page.screenshot({
        path: resolve(out, role + "-overview-dark.png"),
        fullPage: true,
        animations: "disabled",
      });
      await page.getByRole("button", { name: "Switch to light theme" }).click();
      if (role === "owner") {
        await page
          .getByRole("button", { name: "Customise", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Add a widget", exact: true })
          .click();
        // Dec 20: the gallery groups widgets and says what the selected one shows.
        const gallery = page.getByRole("complementary", { name: "Widget details" });
        await gallery.getByRole("heading", { level: 3 }).waitFor();
        assert.equal(
          await page.getByRole("navigation", { name: "Widget groups" }).getByRole("button", { name: /^Insights/ }).count(),
          0,
        );
        await page.screenshot({
          path: resolve(out, "owner-add-widget-gallery.png"),
          animations: "disabled",
        });
        // Dec 21: the gallery stays open, so several widgets go on in one visit and Done closes it.
        for (const widget of ["Payment mix", "Cashier performance", "Counters", "Supplier payments"]) {
          await page.getByRole("button", { name: `Add ${widget}`, exact: true }).click();
        }
        await page.getByText("4 widgets added", { exact: true }).waitFor();
        // Dec 21: the Done bar sits inside the window, not below it.
        {
          const done = await page.getByRole("button", { name: "Done", exact: true }).boundingBox();
          const viewport = page.viewportSize();
          assert.ok(done && viewport && done.y + done.height <= viewport.height, "the gallery's Done button is on screen");
        }
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await page.locator('[data-widget-key="owner.payment-mix"]').getByText("How customers paid", { exact: true }).waitFor();
        const counters = page.getByRole("list", { name: "Counter status" });
        await counters.getByText("Check-in delayed", { exact: true }).waitFor();
        assert.equal(await counters.getByRole("listitem").count(), 3);
        assert.equal(
          await counters.getByText("Online", { exact: true }).count(),
          2,
        );
        const payments = page
          .locator("section")
          .filter({ has: page.getByRole("heading", { name: "Supplier payments", exact: true }) })
          .last();
        await payments.getByText("Invoices for this branch only", { exact: true }).waitFor();
        assert.match(await payments.innerText(), /30,000/);
        await payments.getByText("1 supplier · 1 open invoice", { exact: true }).waitFor();
        const disableGridTransitions = () =>
          page.addStyleTag({
            content: ".react-grid-item { transition: none !important; }",
          });
        await disableGridTransitions();
        const financialWidget = page.locator(
          '[data-widget-key="branch.financial"]',
        );
        const moveOneColumn = async (widget, direction) => {
          const handle = widget.locator(".rgl-drag-handle");
          await handle.scrollIntoViewIfNeeded();
          const original = await widget.boundingBox();
          const grip = await handle.boundingBox();
          assert.ok(original && grip);
          await page.mouse.move(grip.x + 10, grip.y + grip.height / 2);
          await page.mouse.down();
          await page.mouse.move(
            grip.x + 10 + direction * (original.width + 14),
            grip.y + grip.height / 2,
            { steps: 12 },
          );
          await page.mouse.up();
          const moved = await widget.boundingBox();
          assert.ok(
            moved && (moved.x - original.x) * direction > 60,
            "widget moved by dragging",
          );
          return moved.x;
        };
        const movedX = await moveOneColumn(financialWidget, 1);
        const cashierWidget = page.locator(
          '[data-widget-key="manager.staff-productivity"]',
        );
        if ((await cashierWidget.boundingBox()).x > movedX - 40)
          await moveOneColumn(cashierWidget, -1);
        assert.equal(await priorities.locator(".rgl-drag-handle").count(), 0);
        assert.equal(await overview.locator(".rgl-drag-handle").count(), 0);
        assert.equal(
          await page.getByRole("list", { name: "Counter status" }).count(),
          1,
        );

        await page.getByRole("button", { name: "Save layout", exact: true }).click();
        await page
          .getByRole("button", { name: "Customise", exact: true })
          .waitFor();
        await page.reload();
        await disableGridTransitions();
        await page.locator('[data-widget-key="owner.payment-mix"]').getByText("How customers paid", { exact: true }).waitFor();
        await page.waitForFunction(
          (x) =>
            Math.abs(
              document
                .querySelector('[data-widget-key="branch.financial"]')
                .getBoundingClientRect().left - x,
            ) < 5,
          movedX,
        );
        await page
          .getByText("Loading dashboard metrics…", { exact: true })
          .waitFor({ state: "hidden" });
        await page.getByRole("list", { name: "Counter status" }).waitFor();
        assert.equal(
          await page
            .getByText("Every closed shift balanced.", { exact: true })
            .count(),
          0,
        );
        await page.screenshot({
          path: resolve(out, "owner-customised-light.png"),
          fullPage: true,
          animations: "disabled",
        });
        await page
          .getByRole("button", { name: "Switch to dark theme" })
          .click();
        await page.mouse.move(8, 8);
        await page
          .getByRole("button", { name: "Switch to light theme" })
          .blur();
        await page.getByRole("tooltip").waitFor({ state: "hidden" });
        await page.screenshot({
          path: resolve(out, "owner-customised-dark.png"),
          fullPage: true,
          animations: "disabled",
        });
        await page
          .getByRole("button", { name: "Switch to light theme" })
          .click();

        await page
          .getByRole("button", { name: "Customise", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Hide Sales, last 7 days" })
          .waitFor();
        await page.screenshot({
          path: resolve(out, "owner-customised-edit.png"),
          fullPage: true,
          animations: "disabled",
        });
        await page
          .getByRole("button", { name: "Hide Payment mix" })
          .click();
        await page.getByRole("button", { name: "Save layout", exact: true }).click();
        await page
          .getByRole("button", { name: "Customise", exact: true })
          .waitFor();
        await page.reload();
        await overview.waitFor();
        assert.equal(
          await page.locator('[data-widget-key="owner.payment-mix"]').getByText("How customers paid", { exact: true }).count(),
          0,
        );
      }
      await page.getByRole("link", { name: /^Open Daily work/ }).click();
    }
    await page
      .getByRole("heading", { name: QUEUE_HEADING })
      .waitFor({ timeout: 30000 });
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
    const paginated = await queueData(page, "all", "", workPageSize);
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
        await workQueue
          .getByRole("button", { name: "Filters", exact: true })
          .click();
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
        assert.equal(
          rowTexts.length,
          moduleRowCount,
          role + " module row count",
        );
        assert.ok(
          rowTexts.every((text) => text.includes(moduleLabel)),
          role + " module rows show " + moduleKey + " tasks",
        );
        await workQueue
          .getByRole("button", { name: "Filters", exact: true })
          .click();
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
    if (v6Queue) {
      const scope = page.getByRole("group", { name: "Dashboard branch scope" });
      // Owners see the whole business; managers see only their own branches.
      const branchesLabel = role === "owner" ? "All branches" : "My branches";
      await scope.getByRole("link", { name: branchesLabel }).click();
      await page
        .getByRole("heading", { level: 1, name: branchesLabel })
        .waitFor();
      const comparison = page.getByRole("region", {
        name: "Branch performance",
      });
      const priorities = page.getByRole("region", {
        name: "Today’s priorities",
      });
      await comparison
        .getByRole("button", { name: /Colombo Central/ })
        .waitFor();
      assert.equal(await comparison.locator("tbody tr").count(), 2);
      assert.equal(
        await comparison.getByRole("button", { name: "Next page" }).count(),
        0,
      );
      // Dec 19: Branches and counters is added in Customise, not shown by default.
      assert.equal(
        await page.getByRole("region", { name: "Branches and counters" }).count(),
        0,
      );
      await reportFit(page, `${role} ${branchesLabel}`);
      await reportFit(page, `${role} ${branchesLabel}`, { width: 1920, height: 960 });
      // Owners get the business-wide Money today card; managers get Expiring soon in its place.
      await page
        .getByRole("heading", {
          name: role === "owner" ? "Money today" : "Expiring soon",
          exact: true,
        })
        .waitFor();
      if (role === "owner") {
        await page.getByText("You owe suppliers", { exact: true }).waitFor();
        await page.getByText("How customers paid", { exact: false }).first().waitFor();
      }
      const mainPerformance = await page.request.get(
        "http://localhost:3000/api/v1/dashboard/performance-today",
        { headers: { "x-branch-id": fixture.main.id } },
      );
      assert.equal(mainPerformance.status(), 200, await mainPerformance.text());
      const mainSales = await mainPerformance.json();
      assert.ok(mainSales.sales > 0 && mainSales.completed >= 1);
      const forbidden = await page.request.get(
        "http://localhost:3000/api/v1/dashboard/performance-today",
        { headers: { "x-branch-id": fixture.unassigned.id } },
      );
      assert.equal(
        forbidden.status(),
        403,
        "unassigned branch metrics are forbidden",
      );
      const duePage = await page.request.get(
        "http://localhost:3000/api/v1/dashboard/work?scope=branches&deadline=due&page=1&pageSize=4",
        { headers: { "x-branch-id": fixture.main.id } },
      );
      assert.equal(duePage.status(), 200);
      const due = await duePage.json();
      assert.ok(due.items.length >= 1 && due.items.length <= 4);
      assert.equal(due.total, due.counts.overdue + due.dueToday);
      assert.ok(
        due.items.every(
          (item) =>
            item.overdue ||
            new Date(item.dueAt).toLocaleDateString("en-CA", {
              timeZone: due.timezone,
            }) ===
              new Date(due.asOf).toLocaleDateString("en-CA", {
                timeZone: due.timezone,
              }),
        ),
      );
      const first = priorities.getByRole("listitem").first();
      await first.waitFor();
      // Rows a page follow the space on screen (three, plus a row for each spare 48 px, Dec 20),
      // so let the page settle and read how many are shown.
      await page.waitForTimeout(1500);
      const shown = await priorities.getByRole("listitem").count();
      assert.ok(shown >= Math.min(3, due.total) && shown <= 9, `priorities shows ${shown} rows`);
      if (due.total > shown) {
        await priorities
          .getByText(new RegExp(`^1–${shown} of \\d+\\+? due items$`))
          .waitFor();
      }
      if (due.total > shown) {
        const secondPage = page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            url.pathname.endsWith("/dashboard/work") &&
            url.searchParams.get("scope") === "branches" &&
            url.searchParams.get("page") === "2" &&
            response.ok()
          );
        });
        await priorities.getByRole("button", { name: "Next page" }).click();
        await secondPage;
        await priorities
          .getByText(new RegExp(`^${shown + 1}–\\d+ of \\d+\\+? due items$`))
          .waitFor();
      }
      assert.equal(
        await scope.getByRole("button", { name: /Switch branch/ }).count(),
        0,
      );
      await page.setViewportSize({ width: 390, height: 844 });
      // The shell transitions its desktop sidebar out of the viewport on resize.
      const waitForMobileLayout = () => page.waitForFunction(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      await waitForMobileLayout();
      await scope.getByRole("link", { name: "Current branch" }).click();
      await page.getByRole("region", { name: "Branch key figures" }).waitFor();
      await waitForMobileLayout();
      await page.setViewportSize({ width: 1440, height: 1100 });
    }
    if (role === "owner") {
      await page.goto("http://localhost:3000/dashboard?work=branches");
      const scopeLoad = page.waitForResponse(
        (r) =>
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
        .getByRole("heading", { name: "Today’s priorities" })
        .waitFor({ timeout: 15000 });
      await page.goto("http://localhost:3000/dashboard?work=branches");
      await page
        .getByRole("heading", { name: "Keep your business moving" })
        .waitFor({ timeout: 15000 });
      // Branch selection is exposed in Current branch scope.
      await page
        .getByRole("group", { name: "Dashboard branch scope" })
        .getByRole("link", { name: "Current branch" })
        .click();
      await page
        .getByRole("button", {
          name: "Branch: Colombo Central. Switch branch",
          exact: true,
        })
        .click();
      const changed = page.waitForResponse(
        (r) =>
          r.url().includes("/dashboard/work?") &&
          r.request().headers()["x-branch-id"] === fixture.other.id &&
          new URL(r.url()).searchParams.get("deadline") === "due",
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
          r.request().headers()["x-branch-id"] === fixture.main.id &&
          new URL(r.url()).searchParams.get("deadline") === "due",
      );
      await page
        .getByRole("button", { name: "Colombo Central", exact: true })
        .click();
      await restored;
      await page.getByRole("link", { name: /^Open Daily work/ }).click();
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
      await page.goto("http://localhost:3000/dashboard?work=branch");
      await page.getByRole("heading", { name: QUEUE_HEADING }).waitFor();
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
