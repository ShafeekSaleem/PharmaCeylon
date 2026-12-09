/**
 * T1 #275 (UI1 #205 box 4): a refund and a shift close on the real Returns and Cash & shift pages,
 * driven by the keyboard alone. Find the sale by its receipt number, choose what comes back and
 * where it goes, the reason, a manager's PIN for a refund over the limit, refund; then count the
 * drawer note by note and close the shift. Every step is a key press or typed text; nothing is
 * clicked. The pages run on the screenshot fixtures (`?page=returns|cash&state=journey`), which
 * record each request, so the test checks what was sent.
 *
 * Usage: npm run build:screenshot -w pos-desktop && node apps/pos-desktop/scripts/keyboard-return-close.mjs
 * PW_CHROMIUM=/path/to/chromium picks the browser; KEYBOARD_SALE_SHOTS=dir keeps screenshots.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const appDir = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const dist = resolve(process.argv[2] ?? join(appDir, "dist/renderer"));
const shots = process.env.KEYBOARD_SALE_SHOTS;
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
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function open(pageName, { width, height, theme }) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    `http://127.0.0.1:${server.address().port}/screenshot.html?page=${pageName}&state=journey&theme=${theme}`,
  );
  const k = page.keyboard;
  const focused = () =>
    page.evaluate(() => {
      const e = document.activeElement;
      return {
        label: e?.getAttribute("aria-label") ?? "",
        id: e?.id ?? "",
        text: (e?.textContent ?? "").trim(),
      };
    });
  const step = async (what, keys) => {
    for (const key of keys) {
      // A person types at least SCAN_GAP_MS (30 ms) apart; faster bursts are the scanner.
      if (key.type) await k.type(key.type, { delay: 70 });
      else await k.press(key);
      await page.waitForTimeout(60);
    }
    if (shots)
      await page.screenshot({
        path: join(
          shots,
          `${pageName}-${width}x${height}-${theme}-${what}.png`,
        ),
      });
  };
  /** Tab forward until the focused control matches, as a person would; fails after 60. */
  const tabTo = async (match) => {
    for (let i = 0; i < 60; i++) {
      await k.press("Tab");
      const f = await focused();
      if (f.label === match || f.id === match || f.text.includes(match)) return;
    }
    throw new Error(`Tab never reached "${match}"`);
  };
  const expectFocus = async (match) => {
    const f = await focused();
    assert.ok(
      f.label === match || f.id === match || f.text.startsWith(match),
      `focus is on ${JSON.stringify(f)}, expected ${match}`,
    );
  };
  return { page, errors, step, tabTo, expectFocus };
}

async function refund(size) {
  const { page, errors, step, tabTo, expectFocus } = await open(
    "returns",
    size,
  );
  await page.getByLabel("Receipt barcode or invoice number").waitFor();
  await page.waitForTimeout(200);

  await step("find", ["F6", { type: "INV-T1-1029-0188" }, "Enter"]);
  await page.getByLabel("Sale found").waitFor();
  await expectFocus("Lines on the sale");
  // The strips: one back, damaged, held. The lancets: one back, onto the shelf.
  await step("lines", ["+", "q", "ArrowDown", "+", "s"]);
  // The reason, by its first letter on the focused list.
  await tabTo("ret-reason");
  await step("reason", [{ type: "d" }]);
  // Rs 6,300.00 is over the Rs 5,000.00 limit: Dilini approves with her PIN.
  await tabTo("Dilini Fernando's PIN");
  await step("pin", [{ type: "1234" }]);
  await step("refund", ["F12"]);
  await page
    .getByRole("status")
    .filter({ hasText: "Refunded Rs 6,300.00" })
    .waitFor();

  const sent = await page.evaluate(() => window.__journey);
  assert.deepEqual(sent.returnFindSale[0], { invoiceNo: "INV-T1-1029-0188" });
  assert.equal(sent.submitReturn.length, 1, "one refund");
  assert.deepEqual(sent.submitReturn[0], {
    saleId: id(1),
    lines: [
      {
        productId: id(101),
        batchId: id(201),
        qty: 1,
        disposition: "quarantine",
      },
      { productId: id(102), batchId: id(202), qty: 1, disposition: "restock" },
    ],
    reasonCode: "damaged",
    coSign: { approverUserId: id(60), pin: "1234" },
  });
  assert.deepEqual(errors, []);
  await page.close();
}

async function closeShift(size) {
  const { page, errors, step, tabTo } = await open("cash", size);
  await page.getByRole("group", { name: "Count the drawer" }).waitFor();
  await page.waitForTimeout(200);

  // Rs 23,330.00 expected: 4 × 5,000, 3 × 1,000, 3 × 100 and Rs 20 in coins: Rs 10 short.
  await tabTo("Number of 5,000 notes");
  await step("count", [
    { type: "4" },
    "Tab",
    "Tab",
    { type: "3" },
    "Tab",
    "Tab",
    { type: "3" },
    "Tab",
    "Tab",
    "Tab",
    { type: "20" },
  ]);
  await tabTo("close-note");
  await step("note", [{ type: "Short Rs 10 in coins" }]);
  await step("close", ["Control+Enter"]);
  await page.getByText("Last close on this till").waitFor();
  await page.getByText("Short Rs 10.00").waitFor();

  const sent = await page.evaluate(() => window.__journey);
  assert.deepEqual(sent.closeShift, [
    {
      count: {
        totalMinor: 2_332_000,
        lines: [
          { denominationMinor: 500_000, count: 4 },
          { denominationMinor: 100_000, count: 3 },
          { denominationMinor: 10_000, count: 3 },
          { denominationMinor: 100, count: 20 },
        ],
      },
      varianceNote: "Short Rs 10 in coins",
    },
  ]);
  assert.deepEqual(errors, []);
  await page.close();
}

try {
  for (const size of [
    { width: 1366, height: 768 },
    { width: 1024, height: 640 },
  ])
    for (const theme of ["light", "dark"]) {
      const at = `${size.width} × ${size.height}, ${theme}`;
      await refund({ ...size, theme });
      console.log(`ok - keyboard-only refund at ${at}`);
      await closeShift({ ...size, theme });
      console.log(`ok - keyboard-only shift close at ${at}`);
    }
} finally {
  await browser.close();
  server.close();
}
