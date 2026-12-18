// Phone emulator test (Phase 1): the test build talks to an API on the CI machine over plain
// http (http://10.0.2.2:3001, the emulator's name for the host). Android release builds refuse
// plain http, so this turns it on in the generated android/ folder of that one build. It never
// touches app.json, so phone builds made for people keep refusing plain http.
//
//   node scripts/mobile-e2e/allow-local-http.mjs apps/mobile/android/app/src/main/AndroidManifest.xml
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ATTR = /android:usesCleartextTraffic="[^"]*"/;

/** The manifest with plain http allowed on its `<application>`, whatever it said before. */
export function allowLocalHttp(manifest) {
  if (!/<application\b/.test(manifest)) {
    throw new Error("No <application> element in the manifest");
  }
  if (ATTR.test(manifest)) {
    return manifest.replace(ATTR, 'android:usesCleartextTraffic="true"');
  }
  return manifest.replace(/<application\b/, '<application android:usesCleartextTraffic="true"');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path) throw new Error("Give the AndroidManifest.xml path");
  writeFileSync(path, allowLocalHttp(readFileSync(path, "utf8")));
  console.log("Plain http allowed for the emulator test build:", path);
}
