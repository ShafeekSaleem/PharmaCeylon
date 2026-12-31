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
import {
  createWriteStream,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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
/**
 * The page's width against the window's. A page that redirects or refreshes its route after
 * the network goes quiet replaces its document mid-read, so wait for the new one and read again.
 */
async function measureWidth(page) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
      }));
    } catch (error) {
      if (attempt >= 3 || !/Execution context was destroyed/.test(String(error)))
        throw error;
      await page.waitForLoadState("networkidle").catch(() => {});
    }
  }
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
  "/settings/loyalty",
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
  /**
   * Why Counter 3 should read as quiet, from the database: an open shift, a staff session still open
   * on its computer, and a check-in older than ten minutes (seed:counters sets 52 hours). Named in
   * the failure, so a run where the seed left one of them out says which.
   */
  const counter3Quiet = async () => {
    const [row] = await prisma.$queryRaw`
      SELECT
        (SELECT count(*)::int FROM till_shift ts WHERE ts.register_id = c.id AND ts.closed_at IS NULL) AS "openShifts",
        (SELECT count(*)::int FROM terminal_staff_session s WHERE s.register_id = c.id AND s.closed_at IS NULL) AS "openSessions",
        (SELECT max(ci.last_seen_at) FROM terminal_check_in ci
           JOIN terminal_enrollment e ON e.id = ci.enrollment_id
           JOIN operational_terminal t ON t.id = e.terminal_id
          WHERE t.register_id = c.id AND e.revoked_at IS NULL) AS "lastSeenAt"
      FROM terminal_counter c
      WHERE c.tenant_id = ${tenant.id}::uuid AND c.label = 'Counter 3'`;
    return `Counter 3 in the database: ${JSON.stringify(row)} at ${new Date().toISOString()}`;
  };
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

  // UI1 #205: "No horizontal page scroll at 1366 × 768 and 1024 × 640 … web usable at 390 px wide."
  await journey(
    "UI1: no page scrolls sideways at 1366 × 768, 1024 × 640 or 390 px",
    async () => {
      const wide = [];
      for (const viewport of [
        { width: 1366, height: 768 },
        { width: 1024, height: 640 },
        { width: 390, height: 844 },
      ]) {
        const { page, context } = await signedIn(OWNER, MAIN, viewport);
        for (const path of PAGES) {
          await open(page, path);
          const m = await measureWidth(page);
          if (m.sw > m.cw + 1) {
            wide.push(`${path} at ${viewport.width}px: ${m.sw} > ${m.cw}`);
            await shot(
              page,
              `scroll-${viewport.width}-${path.replace(/\//g, "_")}`,
            );
          }
        }
        // C1 #397: a customer's own page, on each of its tabs, opened from the directory's first row.
        await open(page, "/customers");
        const firstRow = page.locator("tbody tr").first();
        if (await firstRow.isVisible().catch(() => false)) {
          await firstRow.click();
          // On a wide screen the row opens beside the list, with a link to the full page.
          const fullPage = page.getByRole("link", { name: "Open full page" });
          if (await fullPage.waitFor({ timeout: 5_000 }).then(() => true, () => false)) {
            const m = await measureWidth(page);
            if (m.sw > m.cw + 1) {
              wide.push(`customer panel at ${viewport.width}px: ${m.sw} > ${m.cw}`);
              await shot(page, `scroll-${viewport.width}-customer-panel`);
            }
            await fullPage.click();
          }
          await page.waitForURL(/\/customers\/[0-9a-f-]{36}/, { timeout: 10_000 }).catch(() => {});
          await page.waitForLoadState("networkidle").catch(() => {});
          const tabs = await page.getByRole("tab").allTextContents().catch(() => []);
          for (const [index, label] of ["", ...tabs].entries()) {
            if (index > 0) {
              await page.getByRole("tab").nth(index - 1).click().catch(() => {});
              await page.waitForTimeout(300);
            }
            const m = await measureWidth(page);
            if (m.sw > m.cw + 1) {
              const where = `customer page${label ? ` (${label.trim()})` : ""}`;
              wide.push(`${where} at ${viewport.width}px: ${m.sw} > ${m.cw}`);
              await shot(page, `scroll-${viewport.width}-customer-${index}`);
            }
          }
        }
        await context.close();
      }
      assert.deepEqual(wide, [], "pages wider than the window");
    },
  );

  // Sales history, Dec 27: "pick dates changes the positions of other options, make them static",
  // no stray scroll bar on top, and a sale opens over the list, not side by side.
  await journey(
    "SH2: Sales history's controls stay put, and a sale opens over the list",
    async () => {
      const { page, context, errors } = await signedIn(OWNER, MAIN);
      const dates = page.getByRole("group", { name: "Dates" });
      const chips = page.getByRole("group", { name: "Which sales" });
      const places = async (names) => {
        const out = {};
        for (const [name, locator] of Object.entries(names)) {
          const box = await locator.boundingBox();
          assert.ok(box, `${name} is on the page`);
          out[name] = [box.x, box.y, box.width].map(Math.round).join(",");
        }
        return out;
      };
      const header = {
        ...Object.fromEntries(
          ["Today", "Yesterday", "7 days", "30 days"].map((name) => [
            name,
            dates.getByRole("button", { name, exact: true }),
          ]),
        ),
        "Pick dates": dates.getByRole("button", { name: /^Pick dates/ }),
        Filter: page.getByRole("button", { name: "Filter", exact: true }),
        Search: page.getByRole("searchbox", { name: "Search sales" }),
        Export: page.getByRole("button", { name: "Export", exact: true }),
      };
      const chipPlaces = {
        All: chips.getByRole("button", { name: /^All/ }),
        Refunds: chips.getByRole("button", { name: /^Refunds/ }),
        Voided: chips.getByRole("button", { name: /^Voided/ }),
        Offline: chips.getByRole("button", { name: /^Sent from offline/ }),
      };
      const settled = async () => {
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.waitForTimeout(300);
      };

      await open(page, "/sales");
      await header["30 days"].click();
      const row = page.locator("tbody tr[role='button']").first();
      await row.waitFor();
      await settled();
      const before = await places({ ...header, ...chipPlaces });
      await shot(page, "sh2-list");

      // Pick dates: opening it, and choosing a day, moves nothing.
      await header["Pick dates"].click();
      const picker = page.getByRole("dialog", { name: "Pick dates", exact: true });
      await picker.waitFor();
      assert.deepEqual(await places({ ...header, ...chipPlaces }), before, "opening Pick dates");
      await picker.getByRole("button", { name: /^Sale dates: from/ }).click();
      const calendar = page.getByRole("dialog", { name: /from: choose a date$/ });
      await calendar.waitFor();
      await calendar.getByRole("button", { name: "Next month" }).waitFor();
      await calendar.locator("[data-day]:not([disabled])").first().click();
      await settled();
      assert.deepEqual(await places(header), Object.fromEntries(
        Object.keys(header).map((name) => [name, before[name]]),
      ), "choosing a date");
      await shot(page, "sh2-pick-dates");
      await page.keyboard.press("Escape");
      await picker.waitFor({ state: "hidden" });

      // Each chip: the toolbar stays as it was, whatever the list under it can use.
      await header["30 days"].click();
      await settled();
      for (const chip of [chipPlaces.Refunds, chips.getByRole("button", { name: /^Needs a look/ }), chipPlaces.All]) {
        await chip.click();
        await settled();
        assert.deepEqual(await places({ ...header, ...chipPlaces }), before, "choosing a chip");
      }

      // Nothing above the table scrolls on its own, and the toolbar is one line at this width.
      const scrolls = await page.evaluate(() => {
        const table = document.querySelector("table");
        return [...document.querySelectorAll("main *")]
          .filter((el) => el.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING)
          .filter((el) => !el.contains(table))
          .filter((el) => {
            const { overflowX, overflowY } = getComputedStyle(el);
            return (
              (/auto|scroll/.test(overflowY) && el.scrollHeight > el.clientHeight) ||
              (/auto|scroll/.test(overflowX) && el.scrollWidth > el.clientWidth)
            );
          })
          .map((el) => el.className);
      });
      assert.deepEqual(scrolls, [], "scroll bars above the list");
      const lines = await Promise.all(
        [header.Filter, chipPlaces.All, chipPlaces.Offline, header.Export].map((l) => l.boundingBox()),
      );
      const middles = lines.map((box) => box.y + box.height / 2);
      assert.ok(Math.max(...middles) - Math.min(...middles) < 4, `one toolbar line: ${middles}`);

      // The view icon opens the sale over the page; the list keeps its width underneath.
      const table = page.locator("table").first();
      const width = (await table.boundingBox()).width;
      const view = page.getByRole("button", { name: /^View sale / }).first();
      await view.click();
      const sheet = page.getByRole("dialog");
      await sheet.getByRole("tab", { name: "Items" }).waitFor();
      await settled();
      assert.equal((await table.boundingBox()).width, width, "the list keeps its width");
      const box = await sheet.boundingBox();
      assert.ok(Math.abs(box.x + box.width - 1366) <= 20 && box.height >= 760, "a full-height sheet");
      assert.equal(await sheet.getByRole("link", { name: /full page/ }).count(), 0, "no full page");
      await shot(page, "sh2-sale-open");

      // The receipt copy opens over it, and Esc closes one at a time.
      await sheet.getByRole("button", { name: "Receipt copy" }).click();
      const receipt = page.getByRole("dialog", { name: "Receipt copy" });
      await receipt.waitFor();
      await page.keyboard.press("Escape");
      await receipt.waitFor({ state: "hidden" });
      assert.equal(await page.getByRole("dialog").count(), 1, "the sale is still open");
      await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
      await shot(page, "sh2-sale-open-dark");
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "hidden" });
      await shot(page, "sh2-list-dark");

      // On a phone the sheet is the screen, and nothing runs off the side.
      await page.setViewportSize({ width: 390, height: 844 });
      await open(page, "/sales");
      await header["Pick dates"].click();
      await picker.waitFor();
      let m = await measureWidth(page);
      assert.ok(m.sw <= m.cw + 1, `Pick dates at 390px: ${m.sw} > ${m.cw}`);
      await shot(page, "sh2-phone-dates");
      await header["30 days"].click();
      await settled();
      await row.click({ position: { x: 20, y: 34 } });
      await sheet.getByRole("tab", { name: "Items" }).waitFor();
      m = await measureWidth(page);
      assert.ok(m.sw <= m.cw + 1, `a sale at 390px: ${m.sw} > ${m.cw}`);
      await shot(page, "sh2-phone-sale");

      assert.deepEqual(errors, []);
      await context.close();
    },
  );

  // Sales history, Dec 31: "we dont need full page", "combine items and payments into one sub tab",
  // "make sure everything else is properly working".
  await journey(
    "SH3: a sale opens only in its panel, with its payment under the total, and the rest works",
    async () => {
      const [cases] = await prisma.$queryRaw`
        WITH s AS (
          SELECT s.id, s.status::text, s.change_due, s.offline_command_id, s.stock_posting::text,
                 s.branch_id, s.sold_at, s.customer_id,
                 count(DISTINCT p.method) FILTER (WHERE p.amount > 0) AS methods,
                 bool_or(p.method = 'credit' AND p.amount > 0) AS credit,
                 count(p.id) AS lines
          FROM sale s LEFT JOIN sale_payment p ON p.sale_id = s.id
          WHERE s.tenant_id = ${tenant.id}::uuid
          GROUP BY s.id
        )
        SELECT
          (SELECT id FROM s WHERE status = 'posted' AND change_due > 0 ORDER BY sold_at DESC LIMIT 1) AS change,
          (SELECT id FROM s WHERE status = 'posted' AND methods > 1 ORDER BY sold_at DESC LIMIT 1) AS split,
          (SELECT id FROM s WHERE status = 'posted' AND credit ORDER BY sold_at DESC LIMIT 1) AS credit,
          (SELECT id FROM s WHERE status IN ('partially_refunded', 'refunded') AND lines > 0 AND NOT credit ORDER BY sold_at DESC LIMIT 1) AS refunded,
          (SELECT id FROM s WHERE status = 'voided' ORDER BY sold_at DESC LIMIT 1) AS voided,
          (SELECT id FROM s WHERE lines = 0 ORDER BY sold_at DESC LIMIT 1) AS unrecorded,
          (SELECT id FROM s WHERE status = 'posted' AND branch_id = ${MAIN}::uuid AND lines > 0 AND NOT credit
             AND offline_command_id IS NULL AND stock_posting = 'posted'
             AND NOT EXISTS (SELECT 1 FROM sale_refund_request r WHERE r.sale_id = s.id)
           ORDER BY sold_at DESC LIMIT 1) AS plain`;
      assert.ok(cases.plain && cases.credit, `demo sales to open: ${JSON.stringify(cases)}`);
      const sale = await prisma.sale.findUniqueOrThrow({ where: { id: cases.plain } });

      // A saved address of the old page, opened signed out: it still ends on the sale.
      const out = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      await out.addInitScript((b) => localStorage.setItem("pharmaceylon_branch_id", b), MAIN);
      const fresh = await out.newPage();
      await fresh.goto(`${WEB}/sales/${sale.id}`);
      await fresh.waitForURL(/\/login\?redirect=/);
      await fresh.getByLabel("Email", { exact: true }).fill(OWNER.email);
      await fresh.getByLabel("Password", { exact: true }).fill(OWNER.password);
      await fresh.getByRole("button", { name: "Sign in", exact: true }).click();
      await fresh.getByRole("dialog", { name: sale.invoiceNo }).waitFor({ timeout: 30_000 });
      assert.equal(new URL(fresh.url()).pathname + new URL(fresh.url()).search, `/sales?sale=${sale.id}`);
      await out.close();

      const { page, context, errors } = await signedIn(OWNER, MAIN);
      const sheet = page.getByRole("dialog");
      const items = sheet.getByRole("tab", { name: "Items & payment", exact: true });
      const settled = async () => {
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.waitForTimeout(300);
      };
      const dark = (on) =>
        page.evaluate((theme) => document.documentElement.setAttribute("data-theme", theme), on ? "dark" : "light");
      const openSale = async (id) => {
        await open(page, `/sales?sale=${id}`);
        await items.waitFor();
      };

      // The address the reports used until now.
      await open(page, `/sales/history/${sale.id}`);
      await page.getByRole("dialog", { name: sale.invoiceNo }).waitFor();
      assert.equal(new URL(page.url()).search, `?sale=${sale.id}`);

      // The top search finds the sale and opens the same panel.
      await open(page, "/dashboard");
      await page.getByRole("combobox", { name: /^Search products, sales/ }).fill(sale.invoiceNo);
      await page.getByRole("option", { name: new RegExp(sale.invoiceNo) }).first().click();
      await page.getByRole("dialog", { name: sale.invoiceNo }).waitFor();

      // Every way of paying: the lines add up to what is under them, and nothing runs off the side.
      const amount = (text) => {
        const value = Number(text.replace(/[^0-9.]/g, ""));
        return Math.round(value * 100) * (/^\s*−/.test(text) ? -1 : 1);
      };
      for (const [name, id] of Object.entries(cases)) {
        if (!id) {
          console.log(`  SH3: no ${name} sale in the demo data`);
          continue;
        }
        await openSale(id);
        const payment = sheet.getByRole("region", { name: "Payment" });
        await payment.waitFor();
        const read = await payment.evaluate((part) => {
          const pairs = (rows) =>
            [...rows].map((row) => [row.querySelector("span").textContent, row.lastElementChild.textContent]);
          const box = part.closest('[role="tabpanel"]');
          return {
            moved: pairs(part.querySelectorAll("li")),
            // The totals are the part's only block; a sale without any ends on its list or a note.
            totals: pairs(part.querySelectorAll(":scope > div:last-child > div")),
            wide: box.scrollWidth > box.clientWidth + 1,
            afterTotal: [...box.querySelectorAll("div")].some(
              (el) => /^Total/.test(el.textContent) &&
                el.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING,
            ),
          };
        });
        const shown = JSON.stringify(read);
        assert.equal(read.wide, false, `${name} fits: ${shown}`);
        assert.ok(read.afterTotal, `${name}: the payment is under the total`);
        const totals = Object.fromEntries(read.totals.map(([label, value]) => [label, amount(value)]));
        if (name === "voided" || name === "unrecorded") {
          assert.deepEqual(totals, {}, `${name} is never called paid: ${shown}`);
        } else {
          const moved = read.moved.reduce((sum, [, value]) => sum + amount(value), 0);
          const paid = totals.Paid ?? totals["Paid after refunds"] ?? 0;
          const onCredit = totals["On credit"] ?? totals["Still owed"] ?? 0;
          assert.equal(moved, paid + onCredit, `${name} adds up: ${shown}`);
        }
        if (name === "credit") {
          assert.ok("Still owed" in totals, `credit owed: ${shown}`);
          if ("On credit" in totals)
            assert.equal(totals["Still owed"], totals["On credit"] + totals["Paid back since"], shown);
        }
        console.log(`  SH3 ${name}: ${read.moved.concat(read.totals).map((r) => r.join(" ")).join("; ")}`);
        await shot(page, `sh3-${name}`);
      }
      await openSale(cases.refunded ?? sale.id);
      await dark(true);
      await shot(page, "sh3-dark");
      await dark(false);

      // Keyboard only: find the sale, open it, stay inside the panel, and come back to the list.
      await open(page, "/sales");
      await page.getByRole("searchbox", { name: "Search sales" }).fill(sale.invoiceNo);
      const view = page.getByRole("button", { name: `View sale ${sale.invoiceNo}`, exact: true });
      await view.waitFor();
      await settled();
      await view.focus();
      await page.keyboard.press("Enter");
      await items.waitFor();
      for (let press = 0; press < 12; press += 1) {
        await page.keyboard.press(press % 5 === 4 ? "Shift+Tab" : "Tab");
        assert.ok(
          await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
          `Tab ${press + 1} stays in the panel`,
        );
      }
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "hidden" });
      assert.match((await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) ?? "", /^View sale/);
      await page.waitForURL((url) => !url.searchParams.has("sale"));

      // Filter narrows the list, and clearing it brings the list back.
      await page.getByRole("searchbox", { name: "Search sales" }).fill("");
      await page.getByRole("button", { name: "30 days", exact: true }).click();
      await page.getByRole("button", { name: "Filter", exact: true }).click();
      const panel = page.getByRole("dialog", { name: "Sales filters" });
      await panel.getByRole("button", { name: /^Payment/ }).click();
      await panel.getByRole("option", { name: "Card", exact: true }).click();
      await panel.getByRole("button", { name: "Apply" }).click();
      await panel.waitFor({ state: "hidden" });
      assert.match(
        await page.evaluate(() => document.activeElement?.textContent ?? ""),
        /^Filter/,
        "focus goes back to Filter",
      );
      await page.getByRole("button", { name: "Clear filter" }).waitFor();
      await settled();
      const paidBy = await page.locator("tbody tr[role='button'] td:nth-child(4)").allTextContents();
      assert.ok(paidBy.length > 0 && paidBy.every((text) => /Card/.test(text)), `card sales: ${paidBy}`);
      await page.getByRole("button", { name: "Clear filter" }).click();
      await page.getByRole("button", { name: "Clear filter" }).waitFor({ state: "hidden" });

      // Returns: prepare a refund, review it, step into its sale and back, then cancel it.
      await openSale(sale.id);
      await sheet.getByRole("tab", { name: /^Returns/ }).click();
      await sheet.getByRole("button", { name: "Prepare a refund" }).click();
      await sheet.getByRole("spinbutton").first().fill("1");
      await sheet.getByRole("button", { name: "Prepare refund", exact: true }).click();
      await sheet.getByRole("button", { name: "Cancel refund" }).waitFor();
      await sheet.getByText("Refund waiting", { exact: true }).waitFor();
      assert.equal(
        await sheet.getByRole("tab", { name: /^Returns/ }).getAttribute("aria-selected"),
        "true",
        "the panel stays on Returns",
      );
      const request = await prisma.saleRefundRequest.findFirstOrThrow({ where: { saleId: sale.id } });
      await open(page, `/sales?request=${request.id}`);
      const review = page.getByRole("dialog", { name: /^Refund of/ });
      await review.getByRole("button", { name: sale.invoiceNo, exact: true }).click();
      await page.getByRole("dialog", { name: sale.invoiceNo }).waitFor();
      assert.equal(await page.getByRole("dialog").count(), 1, "one panel at a time");
      await sheet.getByRole("button", { name: "Done" }).click();
      await review.waitFor();
      await openSale(sale.id);
      await sheet.getByRole("tab", { name: /^Returns/ }).click();
      await sheet.getByRole("button", { name: "Cancel refund" }).click();
      await sheet.getByText("Refund waiting", { exact: true }).waitFor({ state: "hidden" });

      // Activity: a note is added and stays.
      await sheet.getByRole("tab", { name: "Activity" }).click();
      const note = `Checked ${randomUUID().slice(0, 8)}`;
      await sheet.getByRole("textbox", { name: "Note for the team" }).fill(note);
      await sheet.getByRole("button", { name: "Add note" }).click();
      await sheet.getByRole("list", { name: "Sale activity" }).getByText(note).waitFor();
      await shot(page, "sh3-activity");

      assert.deepEqual(errors, []);
      await context.close();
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

  // W2 #64: "A fallback ... for that branch only, ends at the set time, and is audited." The web
  // till itself was removed under P7 #53, so a fallback no longer brings checkout back to the web:
  // it shows its banner at that branch only, /pos still says checkout has moved, and it ends on
  // its own at the set time.
  await journey(
    "W2: a fallback shows at that branch only, never brings back a web till, then ends, audited",
    async () => {
      const { page, context, errors } = await signedIn(OWNER, MAIN);
      await open(page, "/settings/desktop-pos");
      await page.getByRole("button", { name: "Start web fallback" }).click();
      await page
        .getByRole("textbox", { name: /Why the counters can't do it/ })
        .fill("T1: counters down for a drill");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Start fallback" })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await shot(page, "w2-fallback-started");

      const banner = page.getByText(/Web fallback is on for this branch until/);
      await open(page, "/pos");
      await banner.waitFor();
      await page
        .getByRole("heading", {
          name: "Checkout has moved to PharmaCeylon POS",
        })
        .waitFor();
      assert.equal(
        await page.getByRole("button", { name: /Complete sale/ }).count(),
        0,
      );
      await shot(page, "w2-fallback-no-web-till");

      // Only Main: Kandy, live too, shows no fallback banner.
      await page.evaluate(
        (b) => localStorage.setItem("pharmaceylon_branch_id", b),
        KANDY,
      );
      await open(page, "/dashboard");
      assert.equal(await banner.count(), 0, "no fallback banner at Kandy");
      await page.evaluate(
        (b) => localStorage.setItem("pharmaceylon_branch_id", b),
        MAIN,
      );

      // It ends on its own at the set time: move the end into the past and the banner is gone.
      await prisma.branch.updateMany({
        where: { tenantId: tenant.id, id: MAIN },
        data: {
          posFallbackStartedAt: new Date(Date.now() - 3_600_000),
          posFallbackEndsAt: new Date(Date.now() - 1000),
        },
      });
      await open(page, "/dashboard");
      assert.equal(await banner.count(), 0, "the fallback ended on its own");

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
      // Dec 19: the default dashboard is four cards that fit one screen; the manager adds the
      // Counters card in Customise.
      await page.getByRole("button", { name: "Customise", exact: true }).click();
      await page.getByRole("button", { name: "Add a widget", exact: true }).click();
      await page.getByRole("button", { name: "Add Counters", exact: true }).click();
      // Dec 21: the gallery stays open after an add, so Done closes it before the save.
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.getByRole("button", { name: "Save layout", exact: true }).click();
      await page.getByRole("button", { name: "Customise", exact: true }).waitFor();
      // Counter problems: all counters are available across the widget pages.
      const status = page.getByRole("list", { name: "Counter status" });
      const counterPanel = page.locator("section").filter({ has: status });
      await status.waitFor();
      const labels = [];
      for (let i = 0; i < 2; i++) {
        labels.push(...(await status.getByRole("listitem").allTextContents()));
        if (i === 0)
          await counterPanel.getByRole("button", { name: "Next page" }).click();
      }
      for (const name of [
        "Counter 1",
        "Counter 2",
        "Counter 3",
        "Dispensary",
      ]) {
        assert.equal(
          labels.filter((label) => label.includes(name)).length,
          1,
          `${name} on the Counters card`,
        );
      }
      assert.ok(
        labels.some(
          (label) =>
            label.includes("Counter 3") && label.includes("Check-in delayed"),
        ),
        `Counter 3 displays Check-in delayed. ${await counter3Quiet()}`,
      );
      await page
        .getByText(/offline sales? waits? on a stock case/)
        .first()
        .waitFor();
      // Counter work: the "At the counter" group counts what the API says waits there and lists it.
      const waiting = feed.counts?.counter ?? 0;
      assert.ok(waiting > 0, "the demo branch has work waiting at a counter");
      await page.getByRole("link", { name: /^Open Daily work/ }).click();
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
      // Money out may be printed with a minus sign ("−254.00"); the label says which way it goes.
      const size = async (label) => Math.abs(await amount(label));
      const sum =
        (await size("Opening float")) +
        (await size("Cash taken")) -
        (await size("Change given")) -
        (await size("Cash refunds")) -
        (await size("Paid out")) +
        (await size("Paid in"));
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

      // The sales: by channel, the rows add up to the report's total, and offline sales are named.
      const summary = page.waitForResponse(
        (r) =>
          /\/api\/v1\/reports\/sales-summary\?days=30(&|$)/.test(r.url()) &&
          !/reportGroupBy/.test(r.url()) &&
          r.ok(),
      );
      await open(page, "/reports?category=sales&report=sales-summary");
      const total = await (await summary).json();
      const byChannel = page.waitForResponse(
        (r) =>
          /\/api\/v1\/reports\/sales-summary\?.*reportGroupBy=channel/.test(
            r.url(),
          ) && r.ok(),
      );
      await page
        .locator("button")
        .filter({ hasText: /^Channel$/ })
        .click();
      const channels = await (await byChannel).json();
      const channelSum = channels.breakdown.reduce(
        (n, row) => n + Number(row.grandTotal),
        0,
      );
      assert.equal(
        Math.round(channelSum * 100),
        Math.round(Number(total.grandTotal) * 100),
        "channels add up to the total",
      );
      assert.equal(
        channels.breakdown.reduce((n, row) => n + row.count, 0),
        total.count,
      );
      // The card around the "Sales by Channel" heading (card > head > title > h3).
      const card = page
        .getByRole("heading", { name: "Sales by Channel" })
        .locator("xpath=ancestor::div[3]");
      for (const row of channels.breakdown) {
        const amount = Number(row.grandTotal).toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
        await card
          .getByText(new RegExp(amount.replace(/[.,]/g, "\\$&")))
          .first()
          .waitFor();
      }
      if (channels.breakdown.some((row) => row.channel === "offline"))
        await card
          .getByText(/offline/i)
          .first()
          .waitFor();
      await shot(page, "w10-sales-by-channel");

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

  // W5 #67: "At a live branch every operations page only plans, approves and shows status", and
  // "held write-offs at a live branch: no Post on the web". Approving on the web hands the physical
  // step to the counter at Main (live); at Negombo (not live yet) the same approval leaves the web
  // button, which shows the check is looking for the right thing.
  await journey(
    "W5: approving at a live branch hands the physical step to the counter",
    async () => {
      const { page, context, errors } = await signedIn(OWNER, MAIN, {
        width: 1366,
        height: 900,
      });
      const NEGOMBO = branchId("NEGOMBO");
      const csrf = async () =>
        (await context.cookies()).find((c) => c.name === "pc_csrf")?.value;
      const post = async (path, branch, body) =>
        page.evaluate(
          async ({ path, branch, body, token }) => {
            const r = await fetch(`/api/v1${path}`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-branch-id": branch,
                "X-CSRF-Token": token,
              },
              body: JSON.stringify(body),
            });
            return { status: r.status, body: await r.json().catch(() => null) };
          },
          { path, branch, body, token: await csrf() },
        );
      const useBranch = (id) =>
        page.evaluate(
          (b) => localStorage.setItem("pharmaceylon_branch_id", b),
          id,
        );

      for (const [code, branch, live] of [
        ["MAIN", MAIN, true],
        ["NEGOMBO", NEGOMBO, false],
      ]) {
        await useBranch(branch);
        // A transfer: approve it on the web, then look for the dispatch.
        const transfer = await prisma.transfer.findFirst({
          where: {
            tenantId: tenant.id,
            fromBranchId: branch,
            status: { in: ["requested", "approved"] },
            executionApprovalId: null,
          },
          orderBy: { createdAt: "desc" },
          select: { transferNumber: true },
        });
        assert.ok(transfer, `a transfer to approve at ${code}`);
        await open(page, "/transfers");
        await page
          .getByText(transfer.transferNumber, { exact: true })
          .first()
          .click();
        let dialog = page.getByRole("dialog").first();
        await dialog
          .getByRole("button", { name: "Approve", exact: true })
          .click();
        await dialog.waitFor({ state: "hidden" });
        await page
          .getByText(transfer.transferNumber, { exact: true })
          .first()
          .click();
        dialog = page.getByRole("dialog").first();
        await dialog.waitFor();
        await page.waitForTimeout(500);
        const ship = dialog.getByRole("button", { name: "Ship / dispatch" });
        if (live) {
          await dialog
            .getByRole("status")
            .filter({ hasText: "Approved — waiting at the counter" })
            .getByText(/Dispatch the goods in PharmaCeylon POS/)
            .waitFor();
          assert.equal(
            await ship.count(),
            0,
            "no Ship on the web at a live branch",
          );
        } else
          assert.equal(await ship.count(), 1, "Ship on the web before go-live");
        await shot(page, `w5-transfer-${code.toLowerCase()}`);
        await page.keyboard.press("Escape");

        // A write-off: requested remotely, approved on the web, posted only at the counter.
        const [batch] = await prisma.$queryRaw`
        SELECT b.id, b.product_id AS "productId" FROM batch b JOIN batch_stock bs ON bs.batch_id = b.id
        WHERE b.tenant_id = ${tenant.id}::uuid AND bs.branch_id = ${branch}::uuid
          AND bs.on_hand_qty - bs.quarantined_qty - bs.reserved_qty > 2 AND b.expiry_date > now() + interval '60 days'
        ORDER BY bs.on_hand_qty DESC LIMIT 1`;
        assert.ok(batch, `a stocked batch at ${code}`);
        const requested = await post("/inventory/adjustment-requests", branch, {
          kind: "damaged",
          productId: batch.productId,
          batchId: batch.id,
          qty: 1,
          reason: "T1: dropped box (drill)",
        });
        assert.ok(
          requested.status < 300,
          `write-off request: ${requested.status} ${JSON.stringify(requested.body)}`,
        );
        await open(page, "/inventory");
        const row = page.getByText("T1: dropped box (drill)").first();
        await row.waitFor();
        await page
          .getByRole("button", { name: "Approve write-off", exact: true })
          .first()
          .click();
        await page
          .getByText(/Write-off approved/)
          .first()
          .waitFor();
        const postButton = page.getByRole("button", { name: "Post write-off" });
        if (live) {
          await page
            .getByRole("status")
            .filter({ hasText: "Post the write-off" })
            .first()
            .waitFor();
          assert.equal(
            await postButton.count(),
            0,
            "no Post write-off on the web at a live branch",
          );
        } else await postButton.first().waitFor();
        await shot(page, `w5-write-off-${code.toLowerCase()}`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    },
  );

  // W5 #67, the rest of "every operations page only plans, approves and shows status": a
  // delivery, a supplier return, a stocktake and opening stock from a product list, each at Main
  // (live) and Negombo (not live). At Main the web prepares and approves, and the physical step
  // waits at the counter; at Negombo the web still receives, dispatches, counts and posts stock.
  await journey(
    "W5: deliveries, supplier returns, stocktakes and opening stock hand the physical step to the counter",
    async () => {
      const { page, context, errors } = await signedIn(OWNER, MAIN, {
        width: 1366,
        height: 900,
      });
      const NEGOMBO = branchId("NEGOMBO");
      const csrf = async () =>
        (await context.cookies()).find((c) => c.name === "pc_csrf")?.value;
      const post = async (path, branch, body) =>
        page.evaluate(
          async ({ path, branch, body, token }) => {
            const r = await fetch(`/api/v1${path}`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-branch-id": branch,
                "X-CSRF-Token": token,
              },
              body: JSON.stringify(body ?? {}),
            });
            return { status: r.status, body: await r.json().catch(() => null) };
          },
          { path, branch, body, token: await csrf() },
        );
      const ok = (res, what) => {
        assert.ok(
          res.status < 300,
          `${what}: ${res.status} ${JSON.stringify(res.body)}`,
        );
        return res.body;
      };
      const useBranch = (id) =>
        page.evaluate(
          (b) => localStorage.setItem("pharmaceylon_branch_id", b),
          id,
        );
      const handoff = (scope, text) =>
        scope.getByRole("status").filter({ hasText: text }).first().waitFor();

      for (const [code, branch, live] of [
        ["MAIN", MAIN, true],
        ["NEGOMBO", NEGOMBO, false],
      ]) {
        await useBranch(branch);
        const [stocked] = await prisma.$queryRaw`
        SELECT b.id, b.product_id AS "productId" FROM batch b JOIN batch_stock bs ON bs.batch_id = b.id
        JOIN product p ON p.id = b.product_id
        WHERE b.tenant_id = ${tenant.id}::uuid AND bs.branch_id = ${branch}::uuid
          -- Only a line the pharmacy still sells can be ordered: the demo seed keeps stock on a
          -- dozen discontinued products, and an on-hand tie could pick one of them.
          AND p.is_active AND p.range_status = 'RANGED'
          AND bs.on_hand_qty - bs.quarantined_qty - bs.reserved_qty > 2 AND b.expiry_date > now() + interval '60 days'
        ORDER BY bs.on_hand_qty DESC LIMIT 1`;
        assert.ok(stocked, `a stocked batch at ${code}`);
        const supplier = await prisma.supplier.findFirst({
          where: { tenantId: tenant.id },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        });

        // A delivery: an order issued on the web; receiving it is the counter's at a live branch.
        const order = ok(
          await post("/purchasing/purchase-orders", branch, {
            supplierId: supplier.id,
            items: [
              {
                productId: stocked.productId,
                orderedQty: 10,
                unitCost: "10.00",
              },
            ],
          }),
          `order at ${code}`,
        );
        ok(
          await post(`/purchasing/purchase-orders/${order.id}/issue`, branch),
          `issue at ${code}`,
        );
        await open(page, `/purchasing?po=${order.id}`);
        let dialog = page.getByRole("dialog").first();
        await dialog
          .getByRole("button", { name: "Prepare delivery" })
          .waitFor();
        const receive = dialog.getByRole("button", { name: "Receive goods" });
        if (live) {
          await handoff(dialog, "Receive goods");
          assert.equal(
            await receive.count(),
            0,
            "no Receive goods at a live branch",
          );
        } else await receive.waitFor();
        await shot(page, `w5-delivery-${code.toLowerCase()}`);
        await page.keyboard.press("Escape");

        // A supplier return: raised and approved on the web; dispatch is the counter's.
        const back = ok(
          await post("/returns", branch, {
            type: "supplier",
            supplierId: supplier.id,
            reason: "T1: damaged in delivery (drill)",
            submit: true,
            items: [
              { productId: stocked.productId, batchId: stocked.id, qty: 1 },
            ],
          }),
          `supplier return at ${code}`,
        );
        await open(page, `/purchasing/supplier-returns?return=${back.id}`);
        dialog = page.getByRole("dialog").first();
        await dialog.getByText("T1: damaged in delivery (drill)").waitFor();
        // An owner's own return may be approved as it is submitted; otherwise approve it here.
        const approve = dialog.getByRole("button", {
          name: "Approve",
          exact: true,
        });
        if (await approve.count()) await approve.click();
        const dispatch = dialog.getByRole("button", {
          name: "Dispatch & complete",
        });
        if (live) {
          await handoff(dialog, "Send the goods back and complete the return");
          assert.equal(
            await dispatch.count(),
            0,
            "no Dispatch at a live branch",
          );
        } else await dispatch.waitFor();
        await shot(page, `w5-supplier-return-${code.toLowerCase()}`);
        await page.keyboard.press("Escape");

        // A stocktake: planned on the web; opening the count is the counter's.
        const count = ok(
          await post("/stocktakes", branch, {
            title: `T1 shelf count ${code}`,
            seedLines: true,
          }),
          `stocktake at ${code}`,
        );
        await open(page, `/stocktakes/${count.id}`);
        await page.getByText(`T1 shelf count ${code}`).first().waitFor();
        const start = page.getByRole("button", { name: "Start counting" });
        if (live) {
          await handoff(page, "Open the count");
          assert.equal(
            await start.count(),
            0,
            "no Start counting at a live branch",
          );
        } else await start.waitFor();
        await shot(page, `w5-stocktake-${code.toLowerCase()}`);

        // Opening stock from a product list: posted by the web before go-live, staged for the
        // counter to post at a live branch, with available stock unchanged until then.
        const name = `T1 Opening Stock ${code} ${randomUUID().slice(0, 6)}`;
        await open(page, "/products/import");
        await page.locator("input[type=file]").setInputFiles({
          name: `t1-opening-${code.toLowerCase()}.csv`,
          mimeType: "text/csv",
          buffer: Buffer.from(
            "Name,Unit,Qty,Cost price,Selling price,Batch no.,Expiry date\n" +
              `${name},Tablet,25,3.10,4.50,T1-OPEN-${code},2028-06-30\n`,
          ),
        });
        await page
          .getByRole("heading", { name: "Match your columns" })
          .waitFor();
        await page.getByRole("button", { name: "Preview import" }).click();
        await page
          .getByRole("heading", { name: "Review before importing" })
          .waitFor();
        await page.getByRole("button", { name: /^Import 1 product/ }).click();
        await page
          .getByRole("heading", { name: "Import complete" })
          .waitFor({ timeout: 60_000 });
        const [onHand] = await prisma.$queryRaw`
        SELECT COALESCE(SUM(bs.on_hand_qty), 0)::int AS qty FROM product p
        LEFT JOIN batch b ON b.product_id = p.id
        LEFT JOIN batch_stock bs ON bs.batch_id = b.id AND bs.branch_id = ${branch}::uuid
        WHERE p.tenant_id = ${tenant.id}::uuid AND p.name = ${name}`;
        if (live) {
          await page
            .getByText(/25 units staged — post\s+opening stock at the counter/)
            .waitFor();
          assert.equal(
            onHand.qty,
            0,
            "staged opening stock is not on hand yet",
          );
        } else
          assert.equal(onHand.qty, 25, "opening stock posted before go-live");
        await shot(page, `w5-opening-stock-${code.toLowerCase()}`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    },
  );

  // W8 #70: "Onboarding and Daily work agree for a fresh tenant." A new owner registers, verifies
  // the emailed code (console delivery: read from the API's log), creates the workspace, and the
  // dashboard's Daily work lists exactly the setup steps Get started says are open.
  await journey(
    "W8: a fresh tenant's Get started and Daily work agree",
    async () => {
      const context = await browser.newContext({
        viewport: { width: 1366, height: 900 },
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const email = `t1-owner-${randomUUID().slice(0, 8)}@example.test`;
      await page.goto(`${WEB}/register`, { waitUntil: "networkidle" });
      await page.getByLabel("First name").fill("Tara");
      await page.getByLabel("Last name").fill("Perera");
      await page.getByLabel("Email", { exact: false }).first().fill(email);
      await page.locator("input[type=password]").nth(0).fill("T1-pass-2026!");
      await page.locator("input[type=password]").nth(1).fill("T1-pass-2026!");
      await page.getByRole("checkbox").check();
      await page
        .getByRole("button", { name: "Create account and continue" })
        .click();
      await page.waitForURL(/verify-email/);
      const apiLog = process.env.T1_API_LOG ?? resolve(out, "api.log");
      let code;
      for (let i = 0; i < 40 && !code; i++) {
        await delay(250);
        const log = readFileSync(apiLog, "utf8");
        code = [
          ...log.matchAll(
            new RegExp(
              `code for ${email.replace(/[.+]/g, "\\$&")}: (\\d{6})`,
              "g",
            ),
          ),
        ].pop()?.[1];
      }
      assert.ok(code, "the verification code reached the API log");
      await page.getByLabel("Verification code").fill(code);
      await page.getByRole("button", { name: "Verify email" }).click();
      await page.getByRole("heading", { name: "Email verified" }).waitFor();
      await page.goto(`${WEB}/onboarding`, { waitUntil: "networkidle" });
      // Pharmacy, first branch, preferences, review: fill what each step requires and go on.
      for (let step = 0; step < 4; step++) {
        await page.waitForTimeout(800);
        for (const input of await page
          .locator(
            "input[type=text], input[type=email], input[type=tel], textarea",
          )
          .all()) {
          if (!(await input.isVisible()) || (await input.inputValue()))
            continue;
          const label = (
            await input.evaluate(
              (e) =>
                e.labels?.[0]?.textContent ??
                e.getAttribute("aria-label") ??
                "",
            )
          ).toLowerCase();
          if (label.includes("optional")) continue;
          await input.fill(
            label.includes("email")
              ? "shop@example.test"
              : label.includes("phone")
                ? "771234567"
                : label.includes("code")
                  ? "T1F"
                  : "T1 Fresh " + label.split(/\W/)[0],
          );
        }
        await page
          .getByRole("button", {
            name: /^(Continue|Save and continue|Create pharmacy workspace)$/,
          })
          .click();
      }
      await page.waitForURL(/get-started/, { timeout: 30_000 });

      const readinessResponse = page.waitForResponse(
        (r) => /\/api\/v1\/setup\/readiness/.test(r.url()) && r.ok(),
      );
      await page.goto(`${WEB}/get-started`, { waitUntil: "networkidle" });
      const readiness = await (await readinessResponse).json();
      const open = readiness.tasks
        .filter((t) => !t.optional && !t.complete && t.available)
        .map((t) => t.title)
        .sort();
      assert.ok(open.length > 0, "a fresh tenant has setup steps open");
      for (const title of open)
        await page.getByText(title, { exact: true }).first().waitFor();
      await shot(page, "w8-get-started");

      const workResponse = page.waitForResponse(
        (r) =>
          /\/api\/v1\/dashboard\/work\?/.test(r.url()) &&
          /pageSize=(?!1&|1$)/.test(r.url()) &&
          r.ok(),
      );
      await page.goto(`${WEB}/dashboard?work=branch`, {
        waitUntil: "networkidle",
      });
      const work = await (await workResponse).json();
      const setup = work.items.filter((i) => i.category === "setup");
      assert.deepEqual(
        setup.map((i) => i.title).sort(),
        open,
        "Daily work lists exactly the open setup steps",
      );
      assert.ok(
        setup.every((i) => i.where === "web" && !i.approval),
        "setup steps are web work, not decisions",
      );
      await page.getByText("To do at this branch").first().waitFor();
      for (const item of setup)
        await page.getByText(item.title).first().waitFor();
      await shot(page, "w8-dashboard");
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
        `the quiet warning. ${await counter3Quiet()}`,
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
  // N1 #391: the bell and the notifications page. Snooze, dismiss with Undo, and Approve from a
  // notification, which goes through the module's own approval.
  await journey(
    "N1: bell and notifications page: snooze, dismiss, undo and approve a write-off",
    async () => {
      // A write-off the manager asks for at Main, for the owner to decide.
      const manager = await signedIn(MANAGER, MAIN);
      const [batch] = await prisma.$queryRaw`
        SELECT bs.batch_id AS "batchId", b.product_id AS "productId"
        FROM batch_stock bs JOIN batch b ON b.id = bs.batch_id
        WHERE bs.tenant_id = ${tenant.id}::uuid AND bs.branch_id = ${MAIN}::uuid
          AND bs.on_hand_qty - bs.quarantined_qty - bs.reserved_qty > 5
          AND b.expiry_date > now() + interval '60 days'
        ORDER BY bs.on_hand_qty DESC LIMIT 1`;
      assert.ok(batch, "a stocked batch at Main");
      const token = (await manager.context.cookies()).find(
        (c) => c.name === "pc_csrf",
      )?.value;
      const requested = await manager.page.evaluate(
        async ({ body, token, branch }) => {
          const r = await fetch("/api/v1/inventory/adjustment-requests", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-branch-id": branch,
              "X-CSRF-Token": token,
            },
            body: JSON.stringify(body),
          });
          return { status: r.status, body: await r.json().catch(() => null) };
        },
        {
          body: {
            productId: batch.productId,
            batchId: batch.batchId,
            qty: 1,
            kind: "lost",
            reason: "N1 journey",
          },
          token,
          branch: MAIN,
        },
      );
      assert.equal(requested.status, 201, JSON.stringify(requested.body));
      const heldId = requested.body?.heldAdjustment?.id;
      assert.ok(heldId, "the write-off is held for approval");
      await manager.context.close();

      const { page, context, errors } = await signedIn(OWNER, MAIN, {
        width: 1366,
        height: 900,
      });
      // Rebuild the owner's alerts now rather than waiting for the 20-second limit.
      await prisma.notificationRefresh.deleteMany({
        where: { tenantId: tenant.id },
      });
      await open(page, "/dashboard");
      await page.getByRole("button", { name: /^Notifications/ }).click();
      await page
        .getByRole("link", { name: "View all notifications" })
        .waitFor();
      await shot(page, "n1-bell");

      await open(page, "/notifications");
      const rows = page.locator("article");
      await rows.first().waitFor();
      await shot(page, "n1-page");
      const tab = (name) =>
        page.getByRole("tab", { name: new RegExp(`^${name}`) });
      const selectTab = async (name) => {
        await tab(name).click();
        await page.waitForFunction(
          (n) =>
            [
              ...document.querySelectorAll(
                '[role="tab"][aria-selected="true"]',
              ),
            ].some((t) => t.textContent.startsWith(n)),
          name,
        );
        await page.waitForTimeout(800);
      };
      const count = async (name) =>
        Number((await tab(name).locator("span").textContent())?.trim() || 0);

      // Snooze a notification that is not the write-off: it leaves the list and waits under Snoozed.
      const other = rows
        .filter({ hasNot: page.getByRole("button", { name: "Approve" }) })
        .first();
      const otherTitle = (
        await other.locator("strong").first().textContent()
      )?.trim();
      const snoozedBefore = await count("Snoozed");
      await other.getByRole("button", { name: /Snooze/ }).click();
      await page.getByRole("menuitem", { name: /For 1 hour/ }).click();
      await page
        .getByRole("status")
        .filter({ hasText: /Snoozed/ })
        .waitFor();
      await page.waitForTimeout(500);
      assert.equal(
        await count("Snoozed"),
        snoozedBefore + 1,
        "Snoozed count goes up",
      );
      await selectTab("Snoozed");
      await page.locator("article", { hasText: otherTitle }).first().waitFor();
      await selectTab("All");
      await rows.first().waitFor();

      // Dismiss one and take it back with Undo.
      const victim = rows
        .filter({ hasNot: page.getByRole("button", { name: "Approve" }) })
        .first();
      const victimTitle = (
        await victim.locator("strong").first().textContent()
      )?.trim();
      const archivedBefore = await count("Archived");
      await victim
        .getByRole("button", { name: "Dismiss", exact: true })
        .click();
      const toast = page.getByRole("status").filter({ hasText: /Dismissed/ });
      await toast.waitFor();
      await toast.getByRole("button", { name: "Undo" }).click();
      await page.waitForTimeout(800);
      assert.equal(
        await count("Archived"),
        archivedBefore,
        "Undo brings it back",
      );
      await page.locator("article", { hasText: victimTitle }).first().waitFor();

      // Approve a write-off from its notification: the dialog calls the module's approval.
      const awaitingBefore = await prisma.heldAdjustment.count({
        where: {
          tenantId: tenant.id,
          branchId: MAIN,
          status: "awaiting_approval",
        },
      });
      const decision = rows
        .filter({ hasText: "Review write-off request" })
        .first();
      await decision.getByRole("button", { name: "Approve" }).click();
      const dialog = page.getByRole("dialog");
      await dialog
        .getByText(/Write-off of/)
        .first()
        .waitFor();
      await shot(page, "n1-approve");
      await dialog
        .getByRole("button", { name: "Approve", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      const approved = await prisma.heldAdjustment.findMany({
        where: {
          tenantId: tenant.id,
          branchId: MAIN,
          status: "approved",
          decidedAt: { gte: new Date(Date.now() - 120_000) },
        },
        select: { id: true, decidedBy: true },
      });
      const owner = await prisma.appUser.findFirstOrThrow({
        where: { email: OWNER.email },
        select: { id: true },
      });
      assert.ok(
        approved.some((row) => row.decidedBy === owner.id),
        "approved under the owner's name",
      );
      assert.equal(
        await prisma.heldAdjustment.count({
          where: {
            tenantId: tenant.id,
            branchId: MAIN,
            status: "awaiting_approval",
          },
        }),
        awaitingBefore - 1,
      );
      assert.ok(heldId);
      assert.deepEqual(errors, []);
      await context.close();
    },
  );

  // OB1 #428: an owner tries the practice pharmacy, finds page help on "?", reads the setup
  // guide, and the go-live check's switch follows what the server says about the branch.
  await journey(
    "OB1: practice pharmacy, page help and the go-live check",
    async () => {
      const { page, context, errors } = await signedIn(OWNER, MAIN);
      const activePractices = () =>
        prisma.tenant.count({
          where: { practiceOfTenantId: tenant.id, isActive: true },
        });

      await open(page, "/practice");
      const create = page.getByRole("button", { name: "Set up practice pharmacy" });
      if (await create.isVisible().catch(() => false)) {
        await create.click();
      }
      const enter = page.getByRole("button", { name: "Open practice pharmacy" }).first();
      await enter.waitFor({ timeout: 60_000 });
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll("button")].some(
            (b) => b.textContent === "Open practice pharmacy" && !b.disabled,
          ),
        undefined,
        { timeout: 60_000 },
      );
      assert.equal(await activePractices(), 1, "one practice pharmacy");
      await enter.click();
      await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
      const leave = page.getByRole("button", { name: "Back to my pharmacy" });
      await leave.waitFor();

      // Page help: "?" opens the customers topics, typing "?" in a field doesn't.
      await open(page, "/customers");
      await page.getByRole("searchbox").or(page.getByRole("textbox")).first().press("?");
      assert.equal(
        await page.getByRole("heading", { name: /^Help ·/ }).count(),
        0,
        "? typed into a field leaves help closed",
      );
      await page.locator("main").click({ position: { x: 5, y: 5 } }).catch(() => {});
      await page.keyboard.press("?");
      await page.getByRole("heading", { name: "Help · Customers" }).waitFor();
      await shot(page, "ob1-help");
      await page.getByRole("link", { name: "Full setup guide" }).click();
      await page.getByRole("heading", { name: "Setup guide" }).waitFor();
      assert.equal(
        await page.getByRole("heading", { name: /^Help ·/ }).count(),
        0,
        "following a help link closes the panel",
      );

      await leave.click();
      await page.waitForURL(/\/(get-started|dashboard)/, { timeout: 30_000 });
      await leave.waitFor({ state: "hidden" });

      // Go-live check at Kandy, set back to setup for the check: the switch is enabled
      // exactly when the server says the branch can go live.
      await prisma.branch.updateMany({
        where: { tenantId: tenant.id, id: KANDY },
        data: { desktopPosRollout: "not_live", desktopPosLiveAt: null },
      });
      try {
        await page.evaluate(
          (b) => localStorage.setItem("pharmaceylon_branch_id", b),
          KANDY,
        );
        const report = page.waitForResponse(
          (r) => r.url().includes("/setup/go-live") && r.request().method() === "GET",
        );
        await open(page, "/get-started/go-live");
        const body = await (await report).json();
        await page.getByRole("heading", { name: "Must pass" }).waitFor();
        const toggle = page.getByRole("button", { name: /^Switch .* live$/ });
        assert.equal(await toggle.isEnabled(), body.canGoLive === true);
        await shot(page, "ob1-go-live");
      } finally {
        await prisma.branch.updateMany({
          where: { tenantId: tenant.id, id: KANDY },
          data: {
            desktopPosRollout: "live",
            desktopPosLiveAt: new Date(Date.now() - 86_400_000),
          },
        });
      }

      // The owner deletes the practice pharmacy, which retires its tenant.
      await page.evaluate(
        (b) => localStorage.setItem("pharmaceylon_branch_id", b),
        MAIN,
      );
      await open(page, "/practice");
      await page.getByRole("button", { name: "Delete practice pharmacy" }).click();
      await page.getByRole("button", { name: "Yes, delete" }).click();
      await page.getByRole("button", { name: "Set up practice pharmacy" }).waitFor();
      assert.equal(await activePractices(), 0, "practice pharmacy retired");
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
