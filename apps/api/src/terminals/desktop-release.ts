import type { DesktopReleaseView } from "@pharmaceylon/shared";

type Env = Readonly<Record<string, string | undefined>>;

const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const SHA256 = /^[0-9a-f]{64}$/;

function httpsUrl(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * W6 #68: the PharmaCeylon POS installer P7 publishes, from the server's configuration. P7 owns
 * signing and hosting, so nothing here builds or guesses a link: without a valid version and an
 * HTTPS download URL the answer is `null`, and the web says the installer isn't published yet.
 * An optional field that is set but invalid (a malformed checksum, an http:// notes link) is
 * reported in `problems` and left out, never shown.
 */
export function readDesktopRelease(env: Env): {
  view: DesktopReleaseView;
  problems: string[];
} {
  const problems: string[] = [];
  const version = env.DESKTOP_RELEASE_VERSION?.trim() ?? "";
  const downloadUrl = httpsUrl(env.DESKTOP_RELEASE_URL);
  if (!version && !env.DESKTOP_RELEASE_URL)
    return { view: { release: null }, problems };
  if (!VERSION.test(version))
    problems.push("DESKTOP_RELEASE_VERSION is not a version like 1.4.2");
  if (!downloadUrl)
    problems.push("DESKTOP_RELEASE_URL is not an https:// link");
  if (problems.length) return { view: { release: null }, problems };

  const rawSha = env.DESKTOP_RELEASE_SHA256?.trim().toLowerCase();
  const sha256 = rawSha && SHA256.test(rawSha) ? rawSha : null;
  if (rawSha && !sha256)
    problems.push("DESKTOP_RELEASE_SHA256 is not 64 hex characters");
  const releaseNotesUrl = httpsUrl(env.DESKTOP_RELEASE_NOTES_URL);
  if (env.DESKTOP_RELEASE_NOTES_URL?.trim() && !releaseNotesUrl)
    problems.push("DESKTOP_RELEASE_NOTES_URL is not an https:// link");
  const published = env.DESKTOP_RELEASE_PUBLISHED_AT?.trim();
  const publishedAt = published ? Date.parse(published) : NaN;
  if (published && Number.isNaN(publishedAt))
    problems.push("DESKTOP_RELEASE_PUBLISHED_AT is not a date like 2026-12-01");

  return {
    view: {
      release: {
        version,
        downloadUrl: downloadUrl!,
        sha256,
        releaseNotesUrl,
        publishedAt: Number.isNaN(publishedAt) ? null : publishedAt,
      },
    },
    problems,
  };
}
