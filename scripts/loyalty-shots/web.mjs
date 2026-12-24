// Temporary: pictures of the web loyalty screens from the built app.
import { randomUUID } from "node:crypto";
import { createWriteStream, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const repo = resolve(import.meta.dirname, "../..");
const out = resolve(repo, "loyalty-shots");
const ids = JSON.parse(readFileSync(resolve(import.meta.dirname, "ids.json"), "utf8"));
const WEB = "http://localhost:3000";
const env = {
  ...process.env, PORT: "3001", WEB_ORIGINS: WEB, JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(),
  JWT_ONBOARDING_SECRET: randomUUID(), EMAIL_DELIVERY_MODE: "console", COOKIE_SECURE: "false", NEXT_TELEMETRY_DISABLED: "1",
};
const kids = [];
const start = (args, cwd, name) => {
  const log = createWriteStream(resolve(out, name + ".log"));
  const child = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.pipe(log); child.stderr.pipe(log); kids.push(child);
};
start(["dist/src/main.js"], resolve(repo, "apps/api"), "api");
start([resolve(repo, "node_modules/next/dist/bin/next"), "start", "-p", "3000", "--hostname", "127.0.0.1"], resolve(repo, "apps/web"), "web-server");
for (const url of ["http://127.0.0.1:3001/api/v1/health", WEB + "/login"])
  for (let n = 0; ; n++) {
    try { if ((await fetch(url)).ok) break; } catch {}
    if (n > 150) throw new Error("not up: " + url);
    await delay(500);
  }
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, colorScheme: "light", timezoneId: "Asia/Colombo" });
const page = await context.newPage();
page.setDefaultTimeout(15_000);
let failed = 0;
const step = async (name, run) => {
  try { await run(); console.log("ok", name); }
  catch (e) { failed++; console.log("FAILED", name, String(e.message).split("\n").slice(0, 6).join(" | ")); await page.screenshot({ path: resolve(out, "failed-" + name + ".png") }).catch(() => {}); }
};
const open = async (path) => { await page.goto(WEB + path, { waitUntil: "networkidle" }).catch(() => {}); await page.waitForTimeout(1200); };
const shot = async (name, opts = {}) => { await page.mouse.move(2, 2); await page.waitForTimeout(500); await page.screenshot({ path: resolve(out, name + ".png"), animations: "disabled", ...opts }); };
const btn = (name) => page.getByRole("button", { name, exact: true });

await page.goto(WEB + "/login");
await page.getByLabel("Email", { exact: true }).fill("owner@pharmaceylon.demo");
await page.getByLabel("Password", { exact: true }).fill(process.env.SEED_OWNER_PASSWORD ?? "Owner123!");
await btn("Sign in").click();
await page.waitForURL(/\/(dashboard|get-started|pos)/, { timeout: 30_000 });
await page.evaluate((b) => localStorage.setItem("pharmaceylon_branch_id", b), ids.branch);

await step("customers-list", async () => { await open("/customers"); await shot("01-web-customers-list"); });
await step("customers-gold", async () => { await page.getByRole("button", { name: /^Gold/ }).first().click(); await page.waitForTimeout(1500); await shot("01b-web-customers-gold"); });
const tab = async (label) => { await page.getByRole("tab", { name: new RegExp("^" + label) }).click(); await page.waitForTimeout(1500); };
await step("overview", async () => { await open("/customers/" + ids.member); await shot("02-web-customer-page", { fullPage: true }); });
await step("points", async () => { await tab("Points"); await shot("03-web-points-history", { fullPage: true }); });
await step("tiers", async () => { await tab("Tier history"); await shot("04-web-tier-history", { fullPage: true }); });
await step("account", async () => { await tab("Account"); await shot("05-web-account", { fullPage: true }); });
await step("adjust", async () => {
  await open("/customers/" + ids.member); await btn("Adjust points").click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Points", { exact: true }).fill("100");
  await d.getByLabel(/^Reason/).fill("Points missed when the counter was offline");
  await shot("07-web-adjust-points"); await d.getByRole("button", { name: "Cancel", exact: true }).click();
});
await step("tier", async () => {
  await btn("Change tier").click();
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Platinum", exact: true }).click();
  await d.getByLabel(/^Until/).fill("2027-06-30");
  await d.getByLabel(/^Reason/).fill("Long-standing customer");
  await shot("08-web-change-tier"); await d.getByRole("button", { name: "Cancel", exact: true }).click();
});
await step("enrol", async () => { await open("/customers/" + ids.visitor); await btn("Enrol in loyalty").click(); await page.getByRole("dialog").getByRole("checkbox").check(); await shot("06-web-join-programme"); });
await step("settings", async () => { await open("/settings/loyalty"); await shot("09-web-loyalty-settings", { fullPage: true }); });
await step("report", async () => { await open("/reports?category=loyalty&report=loyalty"); await page.waitForTimeout(2500); await shot("10-web-loyalty-report", { fullPage: true }); });
await step("dashboard", async () => {
  await open("/dashboard"); await page.waitForTimeout(3000);
  await btn("Customise").click(); await btn("Add a widget").click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Add Rewards Programme", exact: true }).click();
  await btn("Done").click(); await page.waitForTimeout(3000);
  const card = page.locator('[data-widget-key="owner.loyalty"]').first();
  await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(1500);
  await shot("11-web-dashboard");
  await card.screenshot({ path: resolve(out, "11b-web-dashboard-card.png"), animations: "disabled" });
});
await browser.close();
kids.forEach((k) => k.kill());
process.exit(failed ? 1 : 0);
