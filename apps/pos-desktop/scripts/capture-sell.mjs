/**
 * Captures the real Sell page on fixture answers (UI1 #205): the empty sale, the empty sale with a
 * shift open too long, and a sale in progress with cash typed. Light and dark, at the counter's
 * window sizes.
 * Usage: npm run build:screenshot -w pos-desktop && node apps/pos-desktop/scripts/capture-sell.mjs [suffix] [dist]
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
const outDir = join(appDir, "../../docs/design/ui-redesign/screenshots", process.env.SHOT_DIR ?? "pr-sell");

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
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1024, height: 640 },
];
const states = ["empty", "long-shift", "progress"];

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
      await page.goto(`http://127.0.0.1:${port}/screenshot.html?theme=${theme}&page=sell&state=${state}`, {
        waitUntil: "networkidle",
      });
      await page.waitForSelector("[data-screenshot-sell]");
      await page.getByLabel("Scan or search").waitFor();
      await page.waitForTimeout(300);
      if (state === "progress") {
        const search = page.getByLabel("Scan or search");
        for (const code of ["4790000000011", "4790000000011", "4790000000012", "4790000000015"]) {
          await search.fill(code);
          await search.press("Enter");
        }
        await page.locator("#sell-cash").fill("1000");
        await page.getByLabel("Scan or search").focus();
      }
      await page.waitForTimeout(150);
      const name = `sell-${state}-${width}x${height}-${theme}-${suffix}.png`;
      await page.screenshot({ path: join(outDir, name), clip: { x: 0, y: 0, width, height } });
      console.log(name);
      await context.close();
    }
  }
}

await browser.close();
server.close();
