/**
 * T1 #275 (P2b #103): the counter's shell on the real `App`, over the screenshot fixture
 * (`?app=online|custom|unenrolled`, see ScreenshotReconnect.tsx).
 *
 * - After sign-in the counter opens on Sell; every v1 page is reached from the rail; a person
 *   who can't use Counter work doesn't see it; an unenrolled computer opens on first-run setup.
 * - Locking from any page returns to the full-screen sign-in. The same person unlocking gets
 *   their sale back; someone else signing in gets their own (empty) sale, not the last person's.
 *
 * Usage: npm run build:screenshot -w pos-desktop && node apps/pos-desktop/scripts/shell-journey.mjs
 * PW_CHROMIUM=/path/to/chromium picks the browser; SHELL_JOURNEY_SHOTS=dir keeps screenshots.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const appDir = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const dist = resolve(process.argv[2] ?? join(appDir, "dist/renderer"));
const shots = process.env.SHELL_JOURNEY_SHOTS;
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

const PAGES = [
  "Sell",
  "Returns",
  "Counter work",
  "Stock",
  "Cash & shift",
  "This counter",
];

async function open(app, viewport = { width: 1366, height: 768 }) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    `http://127.0.0.1:${server.address().port}/screenshot.html?app=${app}`,
  );
  return { page, errors };
}
const rail = (page) => page.getByRole("navigation", { name: "Pages" });
const current = async (page) =>
  (await rail(page).locator('[aria-current="page"]').textContent())?.trim();
const shot = (page, name) =>
  shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : null;
/** The sale on Sell: what its "Current sale" panel lists. */
const saleText = async (page) =>
  (await page.getByRole("region", { name: "Current sale" }).textContent()) ??
  "";

const results = [];
async function check(name, run) {
  try {
    await run();
    results.push(true);
    console.log(`ok - ${name}`);
  } catch (error) {
    results.push(false);
    console.log(
      `not ok - ${name}\n  ${String(error?.stack ?? error)
        .split("\n")
        .join("\n  ")}`,
    );
  }
}

async function unlockAs(page, name, pin) {
  const pad = page.getByRole("region", { name: "Locked" });
  await pad.waitFor();
  const person = pad.getByRole("button", { name: new RegExp(name) });
  if (await person.count()) await person.first().click();
  await page.keyboard.type(pin, { delay: 70 });
  // Enter on a focused person card isn't the pad's; the pad's own button submits.
  await pad.getByRole("button", { name: /^(Unlock|Sign in)$/ }).click();
}

try {
  await check(
    "opens on Sell and reaches every v1 page from the rail",
    async () => {
      const { page, errors } = await open("online");
      await rail(page).waitFor();
      assert.equal(await current(page), "Sell");
      assert.ok(
        await page.getByRole("region", { name: "Current sale" }).isVisible(),
      );
      for (const label of PAGES) {
        await rail(page)
          .getByRole("button", { name: label, exact: true })
          .click();
        assert.equal(await current(page), label);
        assert.equal(
          await page.getByRole("region", { name: "Current sale" }).isVisible(),
          label === "Sell",
          `${label}: only Sell shows the sale`,
        );
        await shot(page, `rail-${label.replace(/\W+/g, "-").toLowerCase()}`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    },
  );

  await check("hides Counter work from a person who can't use it", async () => {
    const { page, errors } = await open("custom");
    await rail(page).waitFor();
    assert.equal(await current(page), "Sell");
    const labels = (await rail(page).getByRole("button").allTextContents()).map(
      (t) => t.trim(),
    );
    assert.ok(!labels.includes("Counter work"), labels.join(", "));
    for (const label of PAGES.filter((p) => p !== "Counter work"))
      assert.ok(labels.includes(label), `${label} on the rail`);
    assert.deepEqual(errors, []);
    await page.close();
  });

  await check("an unenrolled computer opens on first-run setup", async () => {
    const { page, errors } = await open("unenrolled");
    await page.getByRole("region", { name: "Set up this counter" }).waitFor();
    assert.equal(await rail(page).count(), 0, "no rail before enrolment");
    await shot(page, "unenrolled-setup");
    assert.deepEqual(errors, []);
    await page.close();
  });

  await check(
    "locking from any page returns to the full-screen sign-in",
    async () => {
      const { page, errors } = await open("online");
      await rail(page).waitFor();
      for (const label of PAGES) {
        await rail(page)
          .getByRole("button", { name: label, exact: true })
          .click();
        await rail(page)
          .getByRole("button", { name: "Lock", exact: true })
          .click();
        await page.getByRole("region", { name: "Locked" }).waitFor();
        assert.equal(
          await rail(page).isVisible(),
          false,
          `${label}: the work is hidden while locked`,
        );
        await shot(
          page,
          `locked-from-${label.replace(/\W+/g, "-").toLowerCase()}`,
        );
        await unlockAs(page, "Nimal", "2468");
        await rail(page).waitFor({ state: "visible" });
        assert.equal(
          await current(page),
          label,
          "unlocking returns to the same page",
        );
      }
      assert.deepEqual(errors, []);
      await page.close();
    },
  );

  await check(
    "whose sale is shown: kept for the same person, not shown to the next",
    async () => {
      const { page, errors } = await open("online");
      const search = page.getByLabel("Scan or search");
      await search.waitFor();
      await search.fill("Panadol");
      await search.press("Enter");
      await page
        .getByRole("region", { name: "Current sale" })
        .getByText(/Panadol 500mg/)
        .first()
        .waitFor();

      // A wrong PIN keeps the counter locked.
      await rail(page)
        .getByRole("button", { name: "Lock", exact: true })
        .click();
      await unlockAs(page, "Nimal", "0000");
      await page
        .getByRole("region", { name: "Locked" })
        .getByRole("alert")
        .first()
        .waitFor();
      assert.equal(await rail(page).isVisible(), false);
      // The same person unlocks: their sale is still there.
      await unlockAs(page, "Nimal", "2468");
      await rail(page).waitFor({ state: "visible" });
      assert.match(
        await saleText(page),
        /Panadol 500mg/,
        "Nimal gets his sale back",
      );

      // Someone else signs in at the lock screen: they start on Sell with their own sale.
      await rail(page)
        .getByRole("button", { name: "Lock", exact: true })
        .click();
      await unlockAs(page, "Kamala", "1357");
      await rail(page).waitFor({ state: "visible" });
      assert.equal(await current(page), "Sell");
      await rail(page)
        .getByRole("button", { name: /^Kamala Silva/ })
        .waitFor();
      assert.doesNotMatch(
        await saleText(page),
        /Panadol 500mg/,
        "Kamala does not see Nimal's sale",
      );
      // Nimal's shift is still open on this till, so Kamala can't sell until it is handed over.
      await page
        .getByRole("heading", {
          name: "Nimal Perera's shift is open on this till",
        })
        .waitFor();
      await page.getByRole("button", { name: "Go to Cash & shift" }).waitFor();
      await shot(page, "switched-person");
      const calls = await page.evaluate(() => window.__shell);
      assert.deepEqual(calls, [
        "lock",
        "unlock",
        "unlock",
        "lock",
        "pinSignIn:00000000-0000-4000-8000-000000000012",
      ]);
      assert.deepEqual(errors, []);
      await page.close();
    },
  );
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed}/${results.length} shell checks passed`);
if (failed) process.exit(1);
