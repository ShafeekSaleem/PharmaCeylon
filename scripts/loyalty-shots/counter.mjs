// Temporary: pictures of the counter's loyalty screens. The real pages, on made-up answers.
import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";

const repo = resolve(import.meta.dirname, "../..");
const dist = resolve(repo, "apps/pos-desktop/dist/renderer");
const out = resolve(repo, "loyalty-shots");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  const path = join(dist, (req.url ?? "/").split("?")[0]);
  const file = path.startsWith(dist) && existsSync(path) && !path.endsWith("/") ? path : join(dist, "screenshot.html");
  res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((d) => server.listen(0, "127.0.0.1", d));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1.5, colorScheme: "light", timezoneId: "Asia/Colombo" });
let failed = 0;
const step = async (name, url, run) => {
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/screenshot.html?theme=light&${url}`);
    await page.waitForTimeout(600);
    await run(page, async (file) => { await page.waitForTimeout(400); await page.screenshot({ path: resolve(out, file + ".png"), animations: "disabled" }); });
    console.log("ok", name);
  } catch (e) { failed++; console.log("FAILED", name, String(e.message).split("\n").slice(0, 6).join(" | ")); await page.screenshot({ path: resolve(out, "failed-" + name + ".png") }).catch(() => {}); }
  await page.close();
};
/** Answers the server would give. Runs in the page. */
const answers = (member) => {
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const ok = (value) => Promise.resolve({ ok: true, value });
  const customer = { customerId: id(70), fullName: member ? "Ruwan Silva" : "Tharindu Jayasinghe", phone: member ? "077 123 4504" : "077 123 4511" };
  const catalog = window.pos.catalog;
  window.pos.catalog = async () => { const r = await catalog(); r.value.products.forEach((p) => { p.loyaltyClass = p.isControlled ? "controlled" : p.requiresPrescription ? "prescription_only" : /Balm|Dettol/.test(p.name) ? "retail" : "otc"; }); return r; };
  window.pos.searchCustomers = () => ok([customer]);
  window.pos.customerLoyalty = () => ok({
    programEnabled: true, hasMobile: true,
    consentText: "I agree to join the PharmaCeylon rewards programme. My mobile number and purchases will be used to give me points and member benefits, and I can leave at any time.",
    member: member ? {
      status: "active", tier: { id: id(80), name: "Gold", rank: 2 }, pointsBalance: 1240, pointsValue: "1240.00", expiringSoon: { points: 150, firstOn: "2027-01-13" },
      perks: { memberDiscountPercent: "5.00", freeDelivery: true, priority: true },
    } : null,
    program: { pointValue: "1.00", minRedeemPoints: 100, maxRedeemPercent: 50, smsReady: true },
  });
  window.pos.requestPointsCode = ({ points }) => ok({ codeId: id(81), points, value: `${points}.00`, sentTo: "••• 4504", expiresAt: new Date(Date.now() + 300000).toISOString(), verified: false, attemptsLeft: 3, useBy: null });
  window.pos.verifyPointsCode = () => ok({ codeId: id(81), points: 400, value: "400.00", sentTo: "••• 4504", expiresAt: new Date(Date.now() + 300000).toISOString(), verified: true, attemptsLeft: 3, useBy: new Date(Date.now() + 600000).toISOString() });
};
const scan = async (page, code) => { const box = page.getByLabel("Scan or search"); await box.fill(code); await box.press("Enter"); await page.waitForTimeout(250); };
const addCustomer = async (page) => {
  await page.keyboard.press("F7");
  await page.getByLabel("Find a customer").fill("077 123");
  await page.keyboard.press("Enter");
  await page.locator("li").getByRole("button", { name: /Ruwan Silva|Tharindu/ }).click();
  await page.waitForTimeout(500);
};
/** The catalogue is read as the page opens, so the answers go in before it does. */
const early = (member) => `(() => { const f = ${answers.toString()}; let v; Object.defineProperty(window, "__loyal", { value: true }); const t = setInterval(() => { if (window.pos && !v) { v = 1; clearInterval(t); } }, 0); const def = Object.defineProperty; Object.defineProperty = function (o, k, d) { const r = def.call(Object, o, k, d); if (o === window && k === "pos") f(${member}); return r; }; })()`;

await context.addInitScript({ content: early(true) });
await step("sell", "page=sell&state=empty", async (page, shot) => {
  await addCustomer(page);
  for (const c of ["4790000000015", "4790000000015", "4790000000016", "4790000000011"]) await scan(page, c);
  await shot("12-counter-member-at-sell");
  await page.keyboard.press("F4");
  await page.getByLabel(/Points to spend/).fill("400");
  await page.getByRole("button", { name: /Text the code/ }).click();
  await page.getByLabel("Code the customer reads out").fill("482 913");
  await shot("14-counter-use-points");
  await page.getByRole("button", { name: "Check code", exact: true }).click();
  await page.getByRole("button", { name: /Use Rs/ }).click();
  await shot("15-counter-points-on-bill");
});
await step("payment", "page=cash&state=close", async (page, shot) => {
  await page.evaluate(() => {
    const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
    window.pos.customerAccount = () => Promise.resolve({ ok: true, value: {
      customerId: id(70), fullName: "Ruwan Silva", owesMinor: 845000, creditAllowed: true, creditLimitMinor: 2500000,
      unpaidSales: [
        { saleId: id(91), invoiceNo: "KOL-2026-003904", soldAt: ago(16), unpaidMinor: 520000 },
        { saleId: id(92), invoiceNo: "KOL-2026-004051", soldAt: ago(6), unpaidMinor: 325000 },
      ],
      payments: [{ customerPaymentId: id(93), paymentNo: "CP-0012", amountMinor: 300000, method: "cash", reference: null, createdAt: ago(20), takenBy: "Sachini Rathnayake", branchName: "Kollupitiya", reversed: false, invoiceNos: ["KOL-2026-003777"] }],
    } });
  });
  await page.getByText("Customer payment", { exact: true }).first().click();
  await page.getByLabel("Customer name or mobile").fill("Ruwan"); await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /Ruwan Silva/ }).click();
  await page.getByLabel("Amount", { exact: true }).fill("5200.00");
  await shot("17-counter-customer-payment");
});
await context.close();
const second = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1.5, colorScheme: "light", timezoneId: "Asia/Colombo" });
await second.addInitScript({ content: early(false) });
{
  const page = await second.newPage(); page.setDefaultTimeout(10_000);
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/screenshot.html?theme=light&page=sell&state=empty`);
    await page.waitForTimeout(600); await addCustomer(page); await scan(page, "4790000000015");
    await page.keyboard.press("F3"); await page.getByRole("dialog").getByRole("checkbox").check();
    await page.waitForTimeout(400); await page.screenshot({ path: resolve(out, "13-counter-join.png"), animations: "disabled" }); console.log("ok join");
  } catch (e) { failed++; console.log("FAILED join", String(e.message).slice(0, 600)); await page.screenshot({ path: resolve(out, "failed-join.png") }).catch(() => {}); }
  const paper = await browser.newContext({ viewport: { width: 302, height: 400 }, deviceScaleFactor: 3 });
  const r = await paper.newPage();
  await r.setContent(readFileSync(resolve(import.meta.dirname, "receipt.html"), "utf8"));
  await r.screenshot({ path: resolve(out, "16-counter-receipt.png"), fullPage: true }); console.log("ok receipt");
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
