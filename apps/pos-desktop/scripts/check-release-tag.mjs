// Refuses a desktop release whose tag (pos-v<version>) does not match
// apps/pos-desktop/package.json, so the installer, its update feed and the
// version a counter reports can never disagree.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8"));
const tag = process.argv[2] ?? "";

const TAG_PREFIX = "pos-v";

// Plain x.y.z only: the updater treats a pre-release suffix as a separate channel, and every
// counter follows the newest published release.
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`apps/pos-desktop/package.json version "${version}" must be plain x.y.z (no pre-release suffix).`);
  process.exit(1);
}
if (tag !== `${TAG_PREFIX}${version}`) {
  console.error(`Tag "${tag}" does not match the app version; expected "${TAG_PREFIX}${version}".`);
  console.error("Bump apps/pos-desktop/package.json in a PR first, then tag the merged commit.");
  process.exit(1);
}
console.log(`Releasing Curalio POS ${version} from ${tag}.`);
