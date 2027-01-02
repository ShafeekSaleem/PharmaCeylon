/**
 * T1 #275 (UI1 #205 box 2): no desktop page scrolls sideways at 1366 × 768 or 1024 × 640, light or
 * dark. Loads every screenshot fixture state (Sell, Cash & shift, Returns, Counter work, Stock, the
 * offline and reconnect screens) and every page on the rail of the real App, and fails if the
 * window, or any panel that scrolls, is wider than it shows.
 *
 * Usage: npm run build:screenshot -w pos-desktop && node apps/pos-desktop/scripts/desktop-fit.mjs
 * PW_CHROMIUM=/path/to/chromium picks the browser; DESKTOP_FIT_SHOTS=dir keeps screenshots.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const appDir = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const dist = resolve(process.argv[2] ?? join(appDir, "dist/renderer"));
const shots = process.env.DESKTOP_FIT_SHOTS;
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

if (!existsSync(join(dist, "screenshot.html"))) {
  console.error(
    `Missing ${dist}/screenshot.html — run npm run build:screenshot -w pos-desktop first`,
  );
  process.exit(1);
}
if (shots) mkdirSync(shots, { recursive: true });

const server = createServer((req, res) => {
  const path = join(dist, (req.url ?? "/").split("?")[0]);
  const file =
    path.startsWith(dist) && existsSync(path) && !path.endsWith("/")
      ? path
      : join(dist, "screenshot.html");
  res.writeHead(200, {
    "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
  });
  createReadStream(file).pipe(res);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
);

/** Every fixture state the screenshot build has, each the real page on fixture answers. */
const FIXTURES = [
  "page=sell&state=empty",
  "page=sell&state=progress",
  "page=sell&state=long-shift",
  "page=cash&state=close",
  "page=cash&state=long",
  "page=cash&state=open",
  "page=returns&state=empty",
  "page=returns&state=refund",
  "page=work&state=ready",
  "page=work&state=stale",
  "page=work&state=offline",
  "page=stock",
  "page=offline",
  "page=offline&till=other",
  "reconnect=clean",
  "reconnect=other",
  "app=unenrolled",
];
/**
 * A member on the sale (C1 #397): the search list, their card, the points and join sheets, and the
 * points on the bill each fit, and the points row is on screen without scrolling the pay panel.
 */
async function memberSale(page, base, theme, at, errors) {
  await page.goto(`${base}?page=sell&state=member&theme=${theme}`);
  await page.getByLabel("Scan or search").waitFor();
  const find = async (n) => {
    await page.keyboard.press("F7");
    // No Enter: typing looks them up after a pause, and on a slow machine that answer is already
    // there, so Enter would pick the first customer and close the list this waits for.
    await page.getByLabel("Find a customer").fill("silva");
    const row = page.getByRole("button", { name: /Silva/ }).nth(n);
    await row.waitFor();
    await check(page, `${at} member search`, errors);
    await row.click();
  };
  // Siddhalepa Balm and Dettol, by barcode.
  for (const barcode of ["4790000000015", "4790000000016"]) {
    await page.getByLabel("Scan or search").fill(barcode);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
  }
  await find(1);
  await page.getByText("Not a rewards member").waitFor();
  await page.keyboard.press("F3");
  await page.getByRole("dialog", { name: "Join rewards" }).waitFor();
  await check(page, `${at} member join`, errors);
  await page.keyboard.press("Escape");
  await find(0);
  const points = page.getByRole("button", { name: /Use points/ });
  await points.waitFor();
  await check(page, `${at} member on sale`, errors);
  const box = await points.boundingBox();
  if (!box || box.y + box.height > page.viewportSize().height)
    failures.push(`${at} member on sale: the points row is off screen`);
  await page.keyboard.press("F4");
  await page.getByRole("dialog", { name: "Use points" }).waitFor();
  await page.keyboard.press("Enter");
  await page.getByLabel("Code the customer reads out").fill("4829");
  await check(page, `${at} member points code`, errors);
  await page.getByLabel("Code the customer reads out").fill("482913");
  await page.keyboard.press("Enter");
  await page.getByText(/pts used/).waitFor();
  await check(page, `${at} member points used`, errors);
}

/** The rail of the real App, signed in and online. */
const PAGES = [
  "Sell",
  "Returns",
  "Counter work",
  "Stock",
  "Cash & shift",
  "This counter",
];

/** What scrolls sideways: the window, or any element that scrolls and holds more than it shows. */
const sideways = (page) =>
  page.evaluate(() => {
    const out = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > window.innerWidth + 1)
      out.push(`the window is ${doc.scrollWidth}px wide`);
    for (const el of document.querySelectorAll("*")) {
      const x = getComputedStyle(el).overflowX;
      if (
        (x === "auto" || x === "scroll") &&
        el.scrollWidth > el.clientWidth + 1
      )
        out.push(
          `${el.getAttribute("aria-label") ?? el.tagName.toLowerCase()} holds ${el.scrollWidth}px in ${el.clientWidth}px`,
        );
    }
    return out;
  });

const failures = [];
let checked = 0;
async function check(page, what, errors) {
  const found = await sideways(page);
  checked++;
  if (shots && found.length)
    await page.screenshot({
      path: join(shots, `${what.replace(/\W+/g, "-")}.png`),
    });
  if (found.length || errors.length)
    failures.push(`${what}: ${[...found, ...errors].join("; ")}`);
}

try {
  for (const [width, height] of [
    [1366, 768],
    [1024, 640],
  ])
    for (const theme of ["light", "dark"]) {
      const at = `${width}x${height} ${theme}`;
      const base = `http://127.0.0.1:${server.address().port}/screenshot.html`;
      for (const fixture of FIXTURES) {
        const page = await browser.newPage({ viewport: { width, height } });
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(`${base}?${fixture}&theme=${theme}`);
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(400);
        await check(page, `${at} ${fixture}`, errors);
        await page.close();
      }
      const sale = await browser.newPage({ viewport: { width, height } });
      const saleErrors = [];
      sale.on("pageerror", (e) => saleErrors.push(e.message));
      await memberSale(sale, base, theme, at, saleErrors);
      await sale.close();
      const page = await browser.newPage({ viewport: { width, height } });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}?app=online&theme=${theme}`);
      const rail = page.getByRole("navigation", { name: "Pages" });
      await rail.waitFor();
      for (const label of PAGES) {
        await rail.getByRole("button", { name: label, exact: true }).click();
        await page.waitForTimeout(400);
        await check(page, `${at} app ${label}`, errors);
      }
      await page.close();
      console.log(
        `ok - checked ${FIXTURES.length + PAGES.length} screens at ${at}`,
      );
    }
  assert.deepEqual(
    failures,
    [],
    `screens that scroll sideways:\n${failures.join("\n")}`,
  );
  console.log(`ok - no sideways scroll on ${checked} desktop screens`);
} finally {
  await browser.close();
  server.close();
}
