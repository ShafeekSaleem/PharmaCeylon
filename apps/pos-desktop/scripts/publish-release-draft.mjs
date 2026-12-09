// Puts a checked build on a DRAFT GitHub release for a pos-v<version> tag:
// the installer, its blockmap, the update feed (latest.yml) and SHA256SUMS.txt,
// with release notes the owner reads before publishing. Runs only after
// check-package.mjs and the packaged smoke test have passed, so nothing
// untested ever reaches a release. Counters see it only once it is published.
//
// Needs GH_TOKEN and GITHUB_REPOSITORY (Actions sets both); SIGNED=true|false.
// Usage: node scripts/publish-release-draft.mjs pos-v0.2.0
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const releaseDir = join(appDir, "release");
const tag = process.argv[2];
const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GH_TOKEN;
const signed = process.env.SIGNED === "true";
if (!tag || !repo || !token) {
  console.error("Usage: GH_TOKEN=… GITHUB_REPOSITORY=owner/repo node publish-release-draft.mjs <tag>");
  process.exit(2);
}
const version = tag.replace(/^pos-v/, "");

const api = async (url, init = {}) => {
  const response = await fetch(url.startsWith("https://") ? url : `https://api.github.com/repos/${repo}${url}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...init.headers,
    },
  });
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${url}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
};

// --- What goes on the release ----------------------------------------------
const installer = `Curalio-POS-Setup-${version}.exe`;
const files = [installer, `${installer}.blockmap`, "latest.yml", "SHA256SUMS.txt"];
const missing = files.filter((name) => !existsSync(join(releaseDir, name)));
if (missing.length > 0) {
  console.error(`Missing from release/: ${missing.join(", ")} (have: ${readdirSync(releaseDir).join(", ")})`);
  process.exit(1);
}
const feed = readFileSync(join(releaseDir, "latest.yml"), "utf8");
if (!new RegExp(`^version: ${version.replaceAll(".", "\\.")}$`, "m").test(feed) || !feed.includes(installer)) {
  console.error(`latest.yml does not describe ${installer}:\n${feed}`);
  process.exit(1);
}
const sums = readFileSync(join(releaseDir, "SHA256SUMS.txt"), "utf8");

// --- Find or create the draft ----------------------------------------------
// Drafts are not served by /releases/tags/{tag}; look through the list.
let release = null;
for (let page = 1; page <= 10 && !release; page += 1) {
  const batch = await api(`/releases?per_page=100&page=${page}`);
  release = batch.find((r) => r.tag_name === tag) ?? null;
  if (batch.length < 100) break;
}
if (release && !release.draft) {
  console.error(`${tag} is already published; refusing to change a live release. Bump the version instead.`);
  process.exit(1);
}

const notes = `Curalio POS ${version} for Windows (x64).

**Code signing:** ${signed ? "signed." : "UNSIGNED. Windows SmartScreen warns on first install; compare the SHA-256 below before running it."}

**Server address built in:** ${process.env.BUILT_SERVER_URL || "none. Staff type it at first-run setup."}
**Offline selling:** ${process.env.BUILT_OFFLINE_KEY === "true" ? "the server's offline-grant key is built in." : "OFF in this build: no offline-grant key was set (repository variables POS_OFFLINE_AUTHORITY_KEY_ID / POS_OFFLINE_AUTHORITY_PUBLIC_KEY), so counters cannot sell during an outage unless the PC sets them."}

**Counters only see this release after the draft is published.** Before publishing, follow "Releasing a version" in docs/DESKTOP_RELEASE.md: install it over the current version on a test PC, sign in, make an online sale, confirm the pre-update backup, then publish.

SHA-256:
\`\`\`
${sums.trim()}
\`\`\`

Built by ${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID ?? "?"} from ${process.env.GITHUB_SHA ?? "?"}.`;

const fields = { tag_name: tag, name: `Curalio POS ${version}`, body: notes, draft: true, prerelease: false };
release = release
  ? await api(`/releases/${release.id}`, { method: "PATCH", body: JSON.stringify(fields) })
  : await api("/releases", { method: "POST", body: JSON.stringify(fields) });

// --- Upload, replacing any earlier copy on the same draft --------------------
const uploadUrl = release.upload_url.replace(/\{.*\}$/, "");
for (const name of files) {
  const old = release.assets.find((a) => a.name === name);
  if (old) await api(`/releases/assets/${old.id}`, { method: "DELETE" });
  const body = readFileSync(join(releaseDir, name));
  await api(`${uploadUrl}?name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { "Content-Type": name.endsWith(".exe") ? "application/vnd.microsoft.portable-executable" : "application/octet-stream" },
    body,
  });
  console.log(`uploaded ${name} (${body.length} bytes)`);
}
console.log(`Draft ${tag} is ready for review: ${release.html_url}`);
