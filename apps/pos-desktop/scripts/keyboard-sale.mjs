/**
 * T1 #275 (P2b #103, UI1 #205): a whole sale on the real Sell page, driven by the keyboard alone.
 * Scan, find the customer, link their prescription with the pharmacist's PIN, a discount over the
 * limit with a manager's PIN, card plus cash, complete, and print the receipt. Every step is a key
 * press or typed text; nothing is clicked. The page runs on the screenshot fixture
 * (`?page=sell&state=journey`), which records each request, so the test checks what was sent.
 *
 * Usage: npm run build:screenshot -w pos-desktop && node apps/pos-desktop/scripts/keyboard-sale.mjs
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

const PANADOL = "4790000000011";
const DIAZEPAM = "4790000000017"; // controlled, needs a prescription
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function sale({ width, height, theme }) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    `http://127.0.0.1:${server.address().port}/screenshot.html?page=sell&state=journey&theme=${theme}`,
  );
  await page.getByLabel("Scan or search").waitFor();
  await page.waitForTimeout(200);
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
      else if (key.scan) await k.type(key.scan);
      else await k.press(key);
      await page.waitForTimeout(60);
    }
    if (shots)
      await page.screenshot({
        path: join(shots, `${width}x${height}-${theme}-${what}.png`),
      });
  };
  /** Tab forward until the focused control reads `text`, as a person would; fails after 60. */
  const tabTo = async (text) => {
    for (let i = 0; i < 60; i++) {
      await k.press("Tab");
      const f = await focused();
      if (f.text.includes(text) || f.label === text) return;
    }
    throw new Error(`Tab never reached "${text}"`);
  };
  const expectFocus = async (match) => {
    const f = await focused();
    assert.ok(
      f.label === match || f.id === match || f.text.startsWith(match),
      `focus is on ${JSON.stringify(f)}, expected ${match}`,
    );
  };

  // The customer first (F7), so the prescription sheet finds theirs.
  await step("customer", ["F7", { type: "Kamala" }, "Enter"]);
  await tabTo("Kamala Perera");
  await step("customer-picked", ["Enter"]);
  await expectFocus("Scan or search");

  // Two scans; the controlled item opens the prescription sheet on its search.
  await step("scan", [{ scan: PANADOL }, "Enter", { scan: DIAZEPAM }, "Enter"]);
  await expectFocus("Find a prescription");
  await tabTo("RX-0042");
  await step("rx-linked", ["Enter"]);
  await tabTo("Nirosha Pharmacist");
  await step("pharmacist", ["Enter"]);
  await expectFocus("Nirosha Pharmacist's PIN");
  await step("pharmacist-pin", [{ type: "2468" }, "Enter"]);
  await expectFocus("Scan or search");

  // 50% off the controlled line: over the 10% limit, so a manager approves with their PIN.
  await step("discount", ["F9", { type: "50" }]);
  await tabTo("Nimal Manager");
  await step("manager", ["Enter"]);
  await expectFocus("Nimal Manager's PIN");
  await step("manager-pin", [{ type: "8642" }, "Enter"]);
  await expectFocus("Scan or search");

  // Rs 121.00 to pay: Rs 100 on the card, Rs 21 in cash.
  await tabTo("Split");
  // Past "On account", the last payment method, to the card amount.
  await step("split", ["Enter", "Tab", "Tab"]);
  await expectFocus("sell-card");
  await step("tender", [
    { type: "100" },
    "Tab",
    { type: "A12345" },
    "Tab",
    { type: "21" },
  ]);
  await step("complete", ["F12"]);
  await page.getByText("Sale complete").waitFor();
  await expectFocus("Print receipt");
  const ticket = page.getByRole("region", { name: "Current sale" });
  const customer = await ticket
    .getByRole("button", { name: "Add customer" })
    .locator("..")
    .boundingBox();
  assert.ok(customer, "the customer card is visible");
  for (const name of [/^Recall a held sale/, "Start a return"]) {
    const action = ticket.getByRole("button", { name });
    const box = await action.boundingBox();
    assert.ok(
      box && box.y >= customer.y + customer.height,
      `${name} is below the customer card`,
    );
    assert.ok(
      await action.evaluate((button) => {
        const { left, top, width } = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(left + width / 2, top + 4),
        );
      }),
      `${name} is visible at its top edge`,
    );
  }
  await step("receipt", ["Enter"]);
  await page.getByText("Receipt sent to the printer.").waitFor();

  const sent = await page.evaluate(() => window.__journey);
  assert.deepEqual(sent.searchCustomers, [{ q: "Kamala" }]);
  assert.equal(sent.submitCheckout.length, 1, "one checkout");
  assert.deepEqual(sent.submitCheckout[0], {
    lines: [
      { productId: id(11), qty: 1 },
      { productId: id(17), qty: 1, discountMinor: 2500 },
    ],
    tender: { cashAmount: "21", cardAmount: "100", cardReference: "A12345" },
    dispensing: { customerId: id(70), prescriptionId: id(71) },
    coSign: { approverUserId: id(72), pin: "2468" },
    discountCoSign: { approverUserId: id(73), pin: "8642" },
  });
  assert.deepEqual(sent.printSaleReceipt, [
    { saleId: id(74), printerName: "EPSON_TM_T82III" },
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
      await sale({ ...size, theme });
      console.log(
        `ok - keyboard-only sale at ${size.width} × ${size.height}, ${theme}`,
      );
    }
} finally {
  await browser.close();
  server.close();
}
