/**
 * Captures the real Cash & shift page on fixture answers (UI1 #205): closing a shift with the
 * drawer counted Rs 5 short, the same with the shift open 27 hours, and opening a shift after the
 * last close. Light and dark, at the counter's window sizes.
 * Usage: npm run build:screenshot -w pos-desktop && node apps/pos-desktop/scripts/capture-cash.mjs [suffix] [dist]
 */
import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { createReadStream, existsSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const appDir = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const suffix = process.argv[2] ?? "after";
const dist = resolve(process.argv[3] ?? join(appDir, "dist/renderer"));
const outDir = join(appDir, "../../docs/design/ui-redesign/screenshots", process.env.SHOT_DIR ?? "pr-cash-shift");

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

function serve(root) {
  return createServer((req, res) => {
    const path = join(root, (req.url ?? "/").split("?")[0] || "/screenshot.html");
    const file = path.startsWith(root) && existsSync(path) ? path : join(root, "screenshot.html");
    res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
}

const sizes = [
  { width: 1366, height: 768 },
  { width: 1024, height: 640 },
];
const states = ["close", "long", "open"];

if (!existsSync(join(dist, "screenshot.html"))) {
  console.error(`Missing ${dist}/screenshot.html — run npm run build:screenshot -w pos-desktop first`);
  process.exit(1);
}
await mkdir(outDir, { recursive: true });
const server = serve(dist);
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const port = server.address().port;
const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
);

for (const { width, height } of sizes) {
  for (const theme of ["light", "dark"]) {
    for (const state of states) {
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${port}/screenshot.html?theme=${theme}&page=cash&state=${state}`, {
        waitUntil: "networkidle",
      });
      await page.waitForSelector("[data-screenshot-cash]");
      await page.waitForTimeout(300);
      const cells = page.getByRole("group", { name: "Count the drawer" }).locator("input");
      // 4 × 5,000, 1 × 2,000, 1 × 1,000, 3 × 100, 1 × 20 and Rs 5 in coins: Rs 23,325, Rs 5 short.
      const counts = ["4", "1", "1", "", "3", "", "1", "5"];
      for (const [i, value] of counts.entries()) if (value) await cells.nth(i).fill(value);
      await page.locator("body").click({ position: { x: 1, y: 1 } });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(150);
      const name = `cash-${state}-${width}x${height}-${theme}-${suffix}.png`;
      await page.screenshot({ path: join(outDir, name), clip: { x: 0, y: 0, width, height } });
      console.log(name);
      await context.close();
    }
  }
}

await browser.close();
server.close();
