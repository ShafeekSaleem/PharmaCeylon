/**
 * Captures the real Counter work page on its fixture (UI1 #205): ready, changed since approval,
 * and offline. Light and dark, at the counter's window sizes, before and after the redesign.
 * Usage: npm run build:screenshot -w pos-desktop && node apps/pos-desktop/scripts/capture-work-redesign.mjs [suffix] [dist]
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
const outDir = join(appDir, "../../docs/design/ui-redesign/screenshots", process.env.SHOT_DIR ?? "pr-counter-work");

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
const states = ["ready", "stale", "offline"];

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
      await page.goto(`http://127.0.0.1:${port}/screenshot.html?theme=${theme}&page=work&state=${state}`, {
        waitUntil: "networkidle",
      });
      await page.waitForSelector(`[data-screenshot-work="${state}"]`);
      await page.waitForTimeout(450);
      if (state === "ready") {
        // Five of the seven lines checked, as someone part-way through the delivery.
        const boxes = page.getByRole("checkbox");
        for (let i = 0; i < 5; i++) if (i !== 1) await boxes.nth(i).check();
        // Checking scrolls the panel; show it from its title, as a person opening it would.
        await page.evaluate(() => document.querySelectorAll("section").forEach((el) => (el.scrollTop = 0)));
        await page.waitForTimeout(100);
      }
      const name = `work-${state}-${width}x${height}-${theme}-${suffix}.png`;
      await page.screenshot({ path: join(outDir, name), clip: { x: 0, y: 0, width, height } });
      console.log(name);
      await context.close();
    }
  }
}

await browser.close();
server.close();
