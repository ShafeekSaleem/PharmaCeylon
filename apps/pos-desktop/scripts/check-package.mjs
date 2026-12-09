// Checks a packaged Windows build (release/win-unpacked plus any installer next
// to it) for the things that only exist after electron-builder has run:
//   - every Electron fuse is in the state electron-builder.yml asks for,
//   - the app archive holds the production build only (no screenshot fixture,
//     sources or source maps) and native modules sit outside it,
//   - SHA-256 sums for each installer are written to release/SHA256SUMS.txt so a
//     branch PC can confirm it got the file CI built.
// Run after `npm run dist -w pos-desktop` (or `npm run package`).
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const releaseDir = join(appDir, "release");
const unpacked = join(releaseDir, "win-unpacked");

// electron-builder brings both modules; resolve them through it instead of
// adding direct dependencies that only this check uses.
const builderRequire = createRequire(createRequire(join(appDir, "package.json")).resolve("app-builder-lib/package.json"));
const { getCurrentFuseWire, FuseV1Options } = builderRequire("@electron/fuses");
const asar = builderRequire("@electron/asar");
const yaml = builderRequire("js-yaml");

const failures = [];
const pass = (name, detail) => console.log(`PASS  ${name}${detail ? `  (${detail})` : ""}`);
const fail = (name, detail) => {
  failures.push(name);
  console.log(`FAIL  ${name}${detail ? `  (${detail})` : ""}`);
};
const check = (name, ok, detail) => (ok ? pass(name, detail) : fail(name, detail));

if (!existsSync(unpacked)) {
  console.error("No packaged app in release/win-unpacked. Run `npm run dist -w pos-desktop` first.");
  process.exit(2);
}

// --- Fuses -----------------------------------------------------------------
const config = yaml.load(readFileSync(join(appDir, "electron-builder.yml"), "utf8"));
const wanted = config.electronFuses ?? {};
check("electron-builder.yml sets fuses", Object.keys(wanted).length > 0);

const exe = readdirSync(unpacked).find((name) => name.toLowerCase().endsWith(".exe") && !name.toLowerCase().startsWith("uninstall"));
check("packaged executable present", Boolean(exe), exe);
if (exe) {
  const wire = await getCurrentFuseWire(join(unpacked, exe));
  for (const [key, value] of Object.entries(wanted)) {
    const option = FuseV1Options[key.charAt(0).toUpperCase() + key.slice(1)];
    if (option === undefined) {
      fail(`fuse ${key} is known to @electron/fuses`);
      continue;
    }
    const state = wire[option];
    const expected = value ? 49 : 48; // FuseState.ENABLE / DISABLE
    check(`fuse ${key} = ${value}`, state === expected, `wire state ${state}`);
  }
}

// --- App archive -----------------------------------------------------------
const archive = join(unpacked, "resources", "app.asar");
check("app.asar present", existsSync(archive));
check("no loose app folder beside the archive", !existsSync(join(unpacked, "resources", "app")));
if (existsSync(archive)) {
  const files = asar.listPackage(archive, { isPack: false }).map((f) => f.replaceAll("\\", "/"));
  const offending = files.filter(
    (f) =>
      f.endsWith("/screenshot.html") ||
      f.endsWith(".map") ||
      /^\/src\//.test(f) ||
      // The app's own TypeScript; dependencies may ship .ts alongside their JavaScript.
      (!f.startsWith("/node_modules/") && /\.(ts|tsx)$/.test(f.replace(/\.d\.ts$/, ""))),
  );
  check("archive holds the production build only", offending.length === 0, offending.slice(0, 5).join(", "));
  check("archive has the main entry", files.includes("/dist/main/index.js"));
  const unpackedNative = join(unpacked, "resources", "app.asar.unpacked");
  const nativeInArchive = files.filter((f) => f.endsWith(".node"));
  check(
    "native modules are unpacked beside the archive",
    existsSync(unpackedNative),
    `${nativeInArchive.length} .node entries indexed`,
  );
  // The encrypted store and the Windows session checks cannot start without these.
  for (const binary of [
    "node_modules/better-sqlite3-multiple-ciphers/prebuilds/win32-x64.node",
    "node_modules/koffi/build/koffi/win32_x64/koffi.node",
  ]) {
    check(`Windows x64 binary shipped: ${binary.split("/")[1]}`, existsSync(join(unpackedNative, binary)));
  }
  const pkg = JSON.parse(asar.extractFile(archive, "package.json").toString("utf8"));
  const sourcePkg = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8"));
  check("packaged version matches package.json", pkg.version === sourcePkg.version, pkg.version);
}

// --- Installer checksums ---------------------------------------------------
const installers = readdirSync(releaseDir).filter((name) => name.toLowerCase().endsWith(".exe"));
if (installers.length > 0) {
  const lines = [];
  for (const name of installers) {
    const hash = createHash("sha256");
    await new Promise((resolve, reject) =>
      createReadStream(join(releaseDir, name)).on("data", (d) => hash.update(d)).on("end", resolve).on("error", reject),
    );
    lines.push(`${hash.digest("hex")}  ${name}`);
  }
  writeFileSync(join(releaseDir, "SHA256SUMS.txt"), `${lines.join("\n")}\n`);
  pass("installer checksums written", installers.join(", "));
} else {
  console.log("SKIP  installer checksums (no installer; `npm run package` builds the folder only)");
}

console.log(`\nPackage check ${failures.length === 0 ? "passed" : `FAILED (${failures.length})`}.`);
process.exit(failures.length === 0 ? 0 : 1);
