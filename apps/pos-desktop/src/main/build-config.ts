/**
 * P7 #53: settings a release build carries for the branch PCs it is installed on, so a counter
 * needs no environment variables set by hand. The release workflow passes them from repository
 * variables at build time (electron.vite.config.ts); an environment variable on the PC still wins,
 * e.g. on a test PC pointed at a staging server.
 *
 * All three are public: the server address, and the id and PUBLIC key the counter verifies the
 * server's offline grants with. No secret is ever built into the app.
 */
export type BuildSetting =
  | "POS_API_BASE_URL"
  | "POS_OFFLINE_AUTHORITY_KEY_ID"
  | "POS_OFFLINE_AUTHORITY_PUBLIC_KEY";

declare const __POS_BUILD_CONFIG__: Partial<Record<BuildSetting, string | null>> | undefined;

const built: Partial<Record<BuildSetting, string | null>> =
  typeof __POS_BUILD_CONFIG__ === "undefined" ? {} : __POS_BUILD_CONFIG__;

export function setting(
  name: BuildSetting,
  env: Record<string, string | undefined> = process.env,
  fromBuild: Partial<Record<BuildSetting, string | null>> = built,
): string | undefined {
  return env[name] || fromBuild[name] || undefined;
}
