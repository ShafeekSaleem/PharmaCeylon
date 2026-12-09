// T1 #275: browser journeys over the real web -> Nest -> PostgreSQL stack, on the demo data
// (`prisma:seed` then `seed:counters`: Colombo — Main live on PharmaCeylon POS with four counters,
// an offline counter, shifts, offline sales and an open stock discrepancy case).
//
//   T1_BROWSER_TEST_ACK=ephemeral-database DATABASE_URL=... node scripts/t1/web-journeys.mjs
//
// Needs a disposable, migrated database and the built api (apps/api/dist) and web (.next).
// T1_SKIP_SEED=1 reuses demo data already there; T1_SKIP_SERVERS=1 uses an api on :3001 and a web
// app on :3000 already running. Screenshots and logs go to test-results/t1/.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

if (
  process.env.T1_BROWSER_TEST_ACK !== "ephemeral-database" ||
  !process.env.DATABASE_URL
) {
  throw new Error(
    "Requires T1_BROWSER_TEST_ACK=ephemeral-database and a disposable migrated DATABASE_URL",
  );
}
const repo = resolve(import.meta.dirname, "../..");
const out = resolve(
  process.env.T1_SCREENSHOT_DIR ?? resolve(repo, "test-results/t1"),
);
mkdirSync(out, { recursive: true });
const WEB = "http://localhost:3000";
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const OWNER = {
  email: "owner@pharmaceylon.demo",
  password: process.env.SEED_OWNER_PASSWORD ?? "Owner123!",
};
const MANAGER = {
  email: "manager@pharmaceylon.demo",
  password: process.env.SEED_MANAGER_PASSWORD ?? "Manager123!",
};
const CASHIER = {
  email: "cashier@pharmaceylon.demo",
  password: process.env.SEED_CASHIER_PASSWORD ?? "Cashier123!",
};

const children = [];
function start(args, cwd, name, env) {
  const log = createWriteStream(resolve(out, name + ".log"));
  const child = spawn(process.execPath, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  children.push(child);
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
function seed() {
  for (const script of ["prisma:seed", "seed:counters"]) {
    const run = spawnSync("npm", ["run", script, "-w", "api"], {
      cwd: repo,
      env: process.env,
      encoding: "utf8",
    });
    writeFileSync(
      resolve(out, `seed-${script.replace(":", "-")}.log`),
      run.stdout + run.stderr,
    );
    assert.equal(run.status, 0, `${script} failed; see test-results/t1`);
  }
}

const results = [];
async function journey(name, run) {
  if (
    process.env.T1_ONLY &&
    !process.env.T1_ONLY.split(",").some((only) => name.startsWith(only + ":"))
  )
    return;
  const started = Date.now();
  try {
    await run();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`ok - ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: String(error?.stack ?? error) });
    for (const ctx of browser?.contexts() ?? [])
      for (const [i, p] of ctx.pages().entries())
        await p
          .screenshot({
            path: resolve(out, `failed-${name.split(":")[0]}-${i}.png`),
          })
          .catch(() => {});
    for (const ctx of browser?.contexts() ?? [])
      await ctx.close().catch(() => {});
    console.log(
      `not ok - ${name}\n  ${String(error?.message ?? error)
        .split("\n")
        .join("\n  ")}`,
    );
  }
}

let browser;
async function signedIn(
  who,
  branchId,
  viewport = { width: 1366, height: 768 },
) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/v1/") && r.status() >= 500)
      errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(`${WEB}/login`);
  await page.getByLabel("Email", { exact: true }).fill(who.email);
  await page.getByLabel("Password", { exact: true }).fill(who.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/(dashboard|get-started|pos)/, { timeout: 30_000 });
  if (branchId)
    await page.evaluate(
      (b) => localStorage.setItem("pharmaceylon_branch_id", b),
      branchId,
    );
  return { page, context, errors };
}
async function open(page, path) {
  await page.goto(WEB + path, { waitUntil: "networkidle" }).catch(() => {});
  await page.waitForTimeout(300);
}
const shot = (page, name) =>
  page.screenshot({ path: resolve(out, name + ".png") });

/** Every signed-in page of the web app, as the sidebar and settings reach them. */
const PAGES = [
  "/dashboard",
  "/sales",
  "/products",
  "/products/manage",
  "/products/import",
  "/customers",
  "/prescriptions",
  "/inventory",
  "/inventory/batches",
  "/inventory/movements",
  "/inventory/offline-records",
  "/inventory/stock-cases",
  "/purchasing",
  "/purchasing/deliveries",
  "/purchasing/invoices",
  "/purchasing/supplier-returns",
  "/purchasing/cash-payouts",
  "/suppliers",
  "/transfers",
  "/stocktakes",
  "/returns",
  "/reports",
  "/insights",
  "/audit",
  "/notifications",
  "/users",
  "/users/roles",
  "/users/registrations",
  "/settings",
  "/settings/my-profile",
  "/settings/tenant-profile",
  "/settings/branches",
  "/settings/counters",
  "/settings/desktop-pos",
  "/settings/quick-keys",
  "/settings/receipts",
  "/settings/payments",
  "/settings/offline-selling",
  "/settings/counter-alerts",
  "/settings/approval-rules",
  "/settings/notifications",
  "/settings/password-login",
  "/settings/catalog",
  "/settings/operations",
  "/settings/insights-reports",
  "/settings/appearance",
  "/pos",
];

try {
  if (!process.env.T1_SKIP_SEED) seed();
  const tenant = await prisma.tenant.findFirstOrThrow({
    where: { users: { some: { email: OWNER.email } } },
    select: { id: true },
  });
  const branches = await prisma.branch.findMany({
    where: { tenantId: tenant.id },
    select: { id: true, code: true },
  });
  const branchId = (code) => branches.find((b) => b.code === code).id;
  const MAIN = branchId("MAIN"); // live on PharmaCeylon POS (seed:counters)
  const KANDY = branchId("BRANCH2");
  // A second live branch, so a fallback at Main can be shown to stay at Main.
  await prisma.branch.updateMany({
    where: { tenantId: tenant.id, id: KANDY },
    data: {
      desktopPosRollout: "live",
      desktopPosLiveAt: new Date(Date.now() - 86_400_000),
      posFallbackStartedAt: null,
      posFallbackEndsAt: null,
    },
  });
  await prisma.branch.updateMany({
    where: { tenantId: tenant.id, id: MAIN },
    data: { posFallbackStartedAt: null, posFallbackEndsAt: null },
  });

  if (!process.env.T1_SKIP_SERVERS) {
    const env = {
      PORT: "3001",
      WEB_ORIGINS: WEB,
      JWT_ACCESS_SECRET: "t1-" + randomUUID(),
      JWT_REFRESH_SECRET: "t1-" + randomUUID(),
      JWT_ONBOARDING_SECRET: "t1-" + randomUUID(),
      EMAIL_DELIVERY_MODE: "console",
      COOKIE_SECURE: "false",
      NEXT_TELEMETRY_DISABLED: "1",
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
  }
  await waitFor("http://127.0.0.1:3001/api/v1/health");
  await waitFor(`${WEB}/login`);
  browser = await chromium.launch(
    process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  );

  // UI1 #205: "No horizontal page scroll at 1366 × 768 … web pages usable at 390 px wide."
  await journey(
    "UI1: no page scrolls sideways at 1366 × 768 or 390 px",
    async () => {
      const wide = [];
      for (const viewport of [
        { width: 1366, height: 768 },
        { width: 390, height: 844 },
      ]) {
        const { page, context } = await signedIn(OWNER, MAIN, viewport);
        for (const path of PAGES) {
          await open(page, path);
          const m = await page.evaluate(() => ({
            sw: document.documentElement.scrollWidth,
            cw: document.documentElement.clientWidth,
          }));
          if (m.sw > m.cw + 1) {
            wide.push(`${path} at ${viewport.width}px: ${m.sw} > ${m.cw}`);
            await shot(
              page,
              `scroll-${viewport.width}-${path.replace(/\//g, "_")}`,
            );
          }
        }
        await context.close();
      }
      assert.deepEqual(wide, [], "pages wider than the window");
    },
  );

  // W2 #64: "No web page links to checkout at a live branch outside a fallback."
  await journey(
    "W2: no page links to web checkout at a live branch",
    async () => {
      for (const who of [OWNER, CASHIER]) {
        const { page, context, errors } = await signedIn(who, MAIN);
        const found = [];
        for (const path of PAGES.filter((p) => p !== "/pos")) {
          await open(page, path);
          const links = await page.evaluate(() =>
            [...document.querySelectorAll("a[href]")]
              .filter((a) => /^\/pos(\/|$)/.test(new URL(a.href).pathname))
              .map((a) => a.textContent.trim().slice(0, 40)),
          );
          if (links.length)
            found.push(`${who.email} ${path}: ${links.join(", ")}`);
        }
        assert.deepEqual(found, [], "links to /pos at a live branch");
        await open(page, "/pos");
        // An owner is told checkout moved; a cashier, whose web access is off, to use the counter.
        await page
          .getByRole("heading", {
            name:
              who === OWNER
                ? "Checkout has moved to PharmaCeylon POS"
                : "Use PharmaCeylon POS",
          })
          .waitFor();
        assert.equal(
          await page.getByRole("button", { name: /Complete sale/ }).count(),
          0,
        );
        await shot(page, `w2-live-pos-${who.email.split("@")[0]}`);
        assert.deepEqual(errors, []);
        await context.close();
      }
    },
  );

  // W2 #64: "A fallback restores web checkout for that branch only, ends at the set time, and is
  // audited and visible in sales reports."
  await journey(
    "W2: a fallback restores web checkout at that branch only, then ends, audited and reported",
    async () => {
      const { page, context, errors } = await signedIn(OWNER, MAIN);
      await open(page, "/settings/desktop-pos");
      await page
        .getByRole("button", { name: "Start web POS fallback" })
        .click();
      await page
        .getByRole("textbox", { name: /Why the counters can't sell/ })
        .fill("T1: counters down for a drill");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Start fallback" })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await shot(page, "w2-fallback-started");

      // Web checkout is back at Main: sell one item through the web till.
      const owner = await prisma.appUser.findFirstOrThrow({
        where: { email: OWNER.email },
        select: { id: true },
      });
      const before = new Date();
      await open(page, "/pos");
      const search = page.getByRole("combobox", {
        name: "Scan or search products",
      });
      await search.fill("Potato Chips");
      await page
        .getByRole("option", { name: /Potato Chips 52g/ })
        .first()
        .waitFor();
      await search.press("Enter");
      await page.getByRole("button", { name: /Complete sale/ }).click();
      const sale = await (async () => {
        for (let i = 0; i < 40; i++) {
          const row = await prisma.sale.findFirst({
            where: {
              tenantId: tenant.id,
              branchId: MAIN,
              soldBy: owner.id,
              createdAt: { gte: before },
            },
            select: { id: true, invoiceNo: true },
          });
          if (row) return row;
          await delay(250);
        }
        throw new Error("the web sale was not recorded");
      })();
      await shot(page, "w2-fallback-sale");

      // Only Main: Kandy, live too, still has no web till.
      await page.evaluate(
        (b) => localStorage.setItem("pharmaceylon_branch_id", b),
        KANDY,
      );
      await open(page, "/pos");
      await page
        .getByRole("heading", {
          name: "Checkout has moved to PharmaCeylon POS",
        })
        .waitFor();

      // The sale is labelled a fallback sale in Sales, and the Sales list finds it under Fallback.
      await page.evaluate(
        (b) => localStorage.setItem("pharmaceylon_branch_id", b),
        MAIN,
      );
      await open(page, `/sales/${sale.id}`);
      const channel = page
        .locator("dt", { hasText: /^Channel$/ })
        .locator("xpath=following-sibling::dd[1]");
      assert.equal((await channel.textContent()).trim(), "Fallback");
      await shot(page, "w2-fallback-sale-detail");
      await open(page, "/sales");
      await page
        .getByRole("button", { name: /^Fallback/ })
        .first()
        .click();
      await page.getByText(sale.invoiceNo).first().waitFor();
      await shot(page, "w2-fallback-sales-list");

      // It ends on its own at the set time: move the end into the past and the web till is gone.
      await prisma.branch.updateMany({
        where: { tenantId: tenant.id, id: MAIN },
        data: {
          posFallbackStartedAt: new Date(Date.now() - 3_600_000),
          posFallbackEndsAt: new Date(Date.now() - 1000),
        },
      });
      await open(page, "/pos");
      await page
        .getByRole("heading", {
          name: "Checkout has moved to PharmaCeylon POS",
        })
        .waitFor();

      const audits = await prisma.auditEvent.findMany({
        where: {
          tenantId: tenant.id,
          branchId: MAIN,
          eventName: { startsWith: "branch.pos_fallback" },
        },
        select: { eventName: true, actorUserId: true },
      });
      assert.ok(
        audits.some((a) => a.eventName === "branch.pos_fallback_started"),
        "start is audited",
      );
      assert.deepEqual(errors, []);
      await context.close();
    },
  );

  // W9 #71: "The manager's dashboard surfaces every counter problem and every job waiting at a
  // counter." Runs before W6, which reports Counter 3 lost.
  await journey(
    "W9: the manager's dashboard shows counter problems and counter work",
    async () => {
      const { page, context, errors } = await signedIn(MANAGER, MAIN, {
        width: 1366,
        height: 900,
      });
      const work = page.waitForResponse(
        (r) => /\/api\/v1\/dashboard\/work\?/.test(r.url()) && r.ok(),
      );
      await open(page, "/dashboard");
      const feed = await (await work).json();
      // Counter problems: every counter is listed with its state; the quiet one says so.
      const status = page.getByRole("list", { name: "Counter status" });
      await status.waitFor();
      for (const name of ["Counter 1", "Counter 2", "Counter 3", "Dispensary"])
        assert.equal(
          await status.getByRole("listitem").filter({ hasText: name }).count(),
          1,
          `${name} on the Counters card`,
        );
      await status
        .getByRole("listitem")
        .filter({ hasText: "Counter 3" })
        .getByText("Not heard from", { exact: true })
        .waitFor();
      await page
        .getByText(/offline sales? waits? on a stock case/)
        .first()
        .waitFor();
      // Counter work: the "At the counter" group counts what the API says waits there and lists it.
      const waiting = feed.counts?.counter ?? 0;
      assert.ok(waiting > 0, "the demo branch has work waiting at a counter");
      const chip = page.getByRole("tab", { name: /^At the counter/ });
      await chip.waitFor();
      assert.match(
        (await chip.textContent()) ?? "",
        new RegExp(`${waiting > 200 ? "200\\+" : waiting}$`),
      );
      const counterWork = page.waitForResponse(
        (r) =>
          /\/api\/v1\/dashboard\/work\?/.test(r.url()) &&
          /filter=counter/.test(r.url()) &&
          r.ok(),
      );
      await chip.click();
      const listed = (await (await counterWork).json()).items ?? [];
      assert.ok(listed.length > 0, "counter jobs are listed");
      await page.getByText(listed[0].title, { exact: false }).first().waitFor();
      await status.scrollIntoViewIfNeeded();
      await shot(page, "w9-dashboard");
      assert.deepEqual(errors, []);
      await context.close();
    },
  );

  // W10 #72: "A shift's cash, a day's sales and a batch's stock reconcile from the web, offline
  // periods labelled." The figures are proven in the API; this checks the web shows them whole.
  await journey(
    "W10: a shift's cash, the sales and a batch's stock reconcile on the web",
    async () => {
      const { page, context, errors } = await signedIn(OWNER, MAIN, {
        width: 1366,
        height: 900,
      });
      const minor = (text) =>
        Math.round(
          Number(
            String(text)
              .replace(/[^0-9.\-−]/g, "")
              .replace("−", "-"),
          ) * 100,
        );

      // A shift's cash: the drawer adds up line by line to the expected figure.
      const report = page.waitForResponse(
        (r) => /\/api\/v1\/reports\/shift-cash\?/.test(r.url()) && r.ok(),
      );
      await open(page, "/reports?category=sales&report=shift-cash");
      const { shifts } = await (await report).json();
      const closed = shifts.find((s) => s.status === "closed");
      assert.ok(closed, "a closed shift in the last 7 days");
      await page.getByText(closed.shiftNumber, { exact: true }).first().click();
      const drawer = page.locator(
        `[aria-label="Drawer for shift ${closed.shiftNumber}"]`,
      );
      await drawer.waitFor();
      const amount = async (label) =>
        minor(
          await drawer
            .getByRole("row")
            .filter({
              has: page.getByRole("cell", { name: label, exact: true }),
            })
            .getByRole("cell")
            .nth(1)
            .textContent(),
        );
      const sum =
        (await amount("Opening float")) +
        (await amount("Cash taken")) -
        (await amount("Change given")) -
        (await amount("Cash refunds")) -
        (await amount("Paid out")) +
        (await amount("Paid in"));
      assert.equal(sum, await amount("Expected"), "the drawer adds up");
      assert.equal(await amount("Expected"), closed.expectedCashMinor);
      assert.equal(
        (await amount("Counted")) - (await amount("Expected")),
        await amount("Difference"),
      );
      const offlineShift = shifts.find(
        (s) => s.openedOffline || s.closedOffline,
      );
      if (offlineShift) {
        await page
          .getByText(offlineShift.shiftNumber, { exact: true })
          .first()
          .click();
        await page
          .locator(
            `[aria-label="Drawer for shift ${offlineShift.shiftNumber}"]`,
          )
          .getByText(/while it was offline, then synced/)
          .waitFor();
      }
      await shot(page, "w10-shift-cash");

      // Offline periods are labelled: the offline selling report lists the counter outages.
      await open(page, "/reports?category=sales&report=offline-activity");
      await page.getByText("Outages", { exact: true }).first().waitFor();
      await page.getByText("Sold Offline", { exact: true }).first().waitFor();
      await shot(page, "w10-offline-activity");

      // A batch's stock: the batch list shows what the ledger adds up to.
      const [batch] = await prisma.$queryRaw`
      SELECT b.batch_no AS "batchNo", bs.on_hand_qty AS "onHand",
             (SELECT COALESCE(SUM(l.qty_delta), 0)::int FROM stock_ledger l WHERE l.batch_id = b.id) AS "ledger"
      FROM batch b JOIN batch_stock bs ON bs.batch_id = b.id
      WHERE b.tenant_id = ${tenant.id}::uuid AND bs.branch_id = ${MAIN}::uuid AND bs.on_hand_qty > 0 AND bs.quarantined_qty = 0
        AND (SELECT COUNT(*) FROM batch o WHERE o.tenant_id = b.tenant_id AND o.batch_no = b.batch_no) = 1
      ORDER BY bs.on_hand_qty DESC LIMIT 1`;
      assert.ok(batch, "a stocked batch at Main");
      assert.equal(batch.onHand, batch.ledger, "batch_stock equals the ledger");
      await open(page, "/inventory/batches");
      await page
        .getByRole("searchbox", { name: "Search batches" })
        .or(page.getByRole("textbox", { name: "Search batches" }))
        .fill(batch.batchNo);
      const row = page.getByRole("row").filter({ hasText: batch.batchNo });
      await row.first().waitFor();
      assert.match(
        (await row.first().textContent()) ?? "",
        new RegExp(
          `\\b${batch.onHand.toLocaleString("en-US").replace(",", ",?")}\\b`,
        ),
      );
      await shot(page, "w10-batch");
      assert.deepEqual(errors, []);
      await context.close();
    },
  );

  // W6 #68: "An owner can enroll, nominate, monitor and replace every counter in every branch without
  // the desktop app's settings", the Settings → Counters walk-through ("last heard from, app version,
  // open shift, the quiet warning"), and W3 #65: "An owner can see, from the web, who can work at
  // which counter with what offline capability, and revoke it."
  await journey(
    "W6: Settings → Counters monitors, enrolls, nominates and replaces counters",
    async () => {
      const { page, context, errors } = await signedIn(OWNER, MAIN, {
        width: 1366,
        height: 900,
      });
      await open(page, "/settings/counters");
      // Monitor: every counter with a computer shows when it was last heard from, its app version
      // and its open shift; a counter quiet while a shift is open says so.
      for (const name of [
        "Counter 1",
        "Counter 2",
        "Counter 3",
        "Dispensary",
      ]) {
        const card = page.getByRole("region", { name, exact: true });
        for (const term of ["Last heard from", "App version", "Open shift"])
          assert.equal(
            await card.getByText(term, { exact: true }).count(),
            1,
            `${term} on ${name}`,
          );
      }
      assert.ok(
        (await page
          .getByRole("note")
          .filter({ hasText: /Not heard from for/ })
          .count()) > 0,
        "the quiet warning",
      );
      // Who can work offline, on the offline counter's card.
      const offline = page.getByRole("region", { name: "Offline counter" });
      assert.ok(
        (await offline
          .getByRole("list", { name: "Staff on the offline counter" })
          .getByRole("listitem")
          .count()) > 0,
      );
      await shot(page, "w6-counters");

      // Enroll: add a counter and issue its one-time code.
      const name = `T1 counter ${randomUUID().slice(0, 4)}`;
      await page
        .getByRole("button", { name: "Add counter", exact: true })
        .first()
        .click();
      await page.getByRole("textbox", { name: "Counter name" }).fill(name);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Add counter" })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      const fresh = page.getByRole("region", { name, exact: true });
      await fresh.getByRole("button", { name: "Get enrolment code" }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Issue code" })
        .click();
      await page
        .getByRole("dialog")
        .getByText(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/)
        .waitFor();
      await shot(page, "w6-enrolment-code");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Done" })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await fresh.getByText(/Code waiting, expires/).waitFor();

      // Nominate: authorize another counter as the offline counter. Authorizing nominates nothing.
      const nomination = () =>
        prisma.offlineTerminalNomination.findFirst({
          where: { tenantId: tenant.id, branchId: MAIN },
          select: { terminalId: true, version: true },
        });
      const before = await nomination();
      await page.getByRole("button", { name: "Actions for Counter 2" }).click();
      await page
        .getByRole("menuitem", { name: /Make this the offline counter/ })
        .click();
      await page
        .getByRole("dialog")
        .getByRole("textbox", { name: "Reason" })
        .fill("T1: the front counter has the UPS");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Authorize" })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page
        .getByText(/Waiting for activation/i)
        .first()
        .waitFor();
      assert.deepEqual(
        await nomination(),
        before,
        "authorizing alone nominates nothing",
      );
      await shot(page, "w6-authorized");

      // Replace: report a computer lost; its key stops at once.
      const counter3 = page.getByRole("region", {
        name: "Counter 3",
        exact: true,
      });
      await counter3.getByRole("button", { name: "Report lost" }).click();
      await page
        .getByRole("dialog")
        .getByRole("textbox", { name: "Reason" })
        .fill("T1: stolen overnight (drill)");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Revoke key" })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page.waitForTimeout(500);
      await shot(page, "w6-reported-lost");
      const lost = await prisma.auditEvent.count({
        where: {
          tenantId: tenant.id,
          branchId: MAIN,
          eventName: { contains: "revoke" },
        },
      });
      assert.ok(lost > 0, "the lost report is audited");

      // Every branch: the branch picker on the page offers each of them.
      // The page refreshes its counters in the background, which can close a menu just opened.
      const branchPicker = page.getByRole("button", {
        name: "Branch",
        exact: true,
      });
      let offered = [];
      for (let attempt = 0; attempt < 5 && !offered.length; attempt++) {
        if ((await branchPicker.getAttribute("aria-expanded")) !== "true")
          await branchPicker.click();
        await page.waitForTimeout(400);
        offered = (
          await page
            .locator('[role="listbox"] [role="option"]')
            .allTextContents()
        )
          .map((t) => t.trim())
          .filter(Boolean);
      }
      const all = await prisma.branch.findMany({
        where: { tenantId: tenant.id, isActive: true },
        select: { name: true },
      });
      for (const { name: b } of all)
        assert.ok(
          offered.some((t) => t.startsWith(b)),
          `branch ${b} offered: ${offered.join(" | ")}`,
        );
      assert.deepEqual(errors, []);
      await context.close();
    },
  );
} finally {
  writeFileSync(resolve(out, "results.json"), JSON.stringify(results, null, 2));
  await browser?.close();
  for (const child of children) child.kill();
  await prisma.$disconnect();
}
const failed = results.filter((r) => !r.ok);
console.log(
  `${results.length - failed.length}/${results.length} journeys passed`,
);
if (failed.length) process.exit(1);
