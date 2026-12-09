# Curalio POS desktop: building and releasing for Windows

Part of P7 #53. The counter app (`apps/pos-desktop`) is only installed on Windows x64 PCs.
This page covers how a build is made, checked and released. Counter-side procedures
(enrollment, outages, recovery) are in the counter operations runbook.

## What CI does on every pull request

The `windows-desktop` job in `.github/workflows/ci.yml` runs on `windows-latest`:

1. Installs only the desktop and shared workspaces, type-checks the desktop app.
2. `npm run dist -w pos-desktop` builds the NSIS installer (unsigned in CI).
3. `npm run check:package -w pos-desktop` checks the packaged build:
   - every Electron fuse in `electron-builder.yml` is set that way in the built exe
     (no `ELECTRON_RUN_AS_NODE`, no `NODE_OPTIONS`/inspector, asar integrity on, app only from asar);
   - `app.asar` holds the production build only (no screenshot fixture, sources or source maps);
   - the Windows x64 SQLCipher and koffi binaries are unpacked beside it;
   - the packaged version matches `package.json`;
   - writes `release/SHA256SUMS.txt`.
4. `npm run smoke -w pos-desktop -- --packaged` starts the packaged exe with `--smoke-test`
   against a throwaway data folder: credential store (DPAPI) available, migrations applied,
   database and WAL encrypted, key file wrapped, wrong key rejected, backup written in a worker
   thread, renderer sandboxed with exactly the IPC contract, CSP blocks eval.
5. The installer and its checksums are kept as a workflow artifact for 14 days
   (`curalio-pos-windows-<sha>`), so any PR's build can be installed on a test PC.

The Linux `build-and-test` job still runs the desktop jest suite.

## Releasing a version

Releases live on this repository's GitHub Releases, tagged `pos-v<version>`, and are reserved
for the counter app: counters read the newest published release as their update feed.

1. **Bump the version** in `apps/pos-desktop/package.json` in a normal PR (plain `x.y.z`;
   pre-release suffixes are refused because the updater would treat them as a separate channel). Merge it to `develop`.
2. **Tag the merged commit** `pos-v<version>` and push the tag. `.github/workflows/desktop-release.yml`
   refuses a tag that does not match `package.json`.
3. The workflow builds, runs the package check and the packaged smoke test, and only then
   creates a **draft** release with:
   - `Curalio-POS-Setup-<version>.exe` (the installer),
   - `Curalio-POS-Setup-<version>.exe.blockmap` and `latest.yml` (the update feed),
   - `SHA256SUMS.txt`,
   - notes saying whether the installer is signed.
   To rebuild an existing tag (for example after adding a signing secret), run the workflow by
   hand with that tag; it replaces the draft's files. A published release is never changed.
4. **Before publishing, on a test PC that has the previous version installed:**
   - compare the installer's SHA-256 with the notes (`Get-FileHash .\Curalio-POS-Setup-<v>.exe`);
   - install over the old version; the counter keeps its enrollment and local data;
   - sign in with a staff PIN, make one online sale and print the receipt;
   - check *This counter* shows the new version, and that the `backups` folder beside the
     counter's data (under `%APPDATA%`) has a new backup from this start (`before_upgrade` too
     when the local database schema changed).
5. **Publish the draft.** Counters see the release only from this moment. To stop a rollout
   before it spreads, set the release back to draft (or delete it); counters that have not
   updated yet will not see it.
6. **Tell the back office.** Set the API's `DESKTOP_RELEASE_VERSION`, `DESKTOP_RELEASE_URL` (the
   installer's download link on the release), `DESKTOP_RELEASE_SHA256`, `DESKTOP_RELEASE_NOTES_URL`
   (the release page) and `DESKTOP_RELEASE_PUBLISHED_AT`, and restart the API. *Settings →
   Counters* then offers the download and lists counters still on an older version.

## Settings built into a release

A branch PC needs no environment variables. The release workflow builds these public values into
the app from **repository variables** (Settings → Secrets and variables → Actions → Variables):

| Variable | Value |
| --- | --- |
| `POS_API_BASE_URL` | the production API, e.g. `https://pos.example.lk/api/v1` (HTTPS only). Without it, staff type the address at first-run setup. |
| `POS_OFFLINE_AUTHORITY_KEY_ID` | the same value as the API's `OFFLINE_AUTHORITY_KEY_ID` |
| `POS_OFFLINE_AUTHORITY_PUBLIC_KEY` | the Ed25519 **public** key of the API's `OFFLINE_AUTHORITY_PRIVATE_KEY` (PEM) |

Without the offline-grant key a counter cannot verify the server's offline grants, so it never
sells during an outage; the release notes say when a build has no key. An environment variable
of the same name on a PC overrides the built-in value (for example a test PC on staging). Never
put a private key or any secret in these variables: they are readable inside the installed app.

## Code signing

Without a certificate the installer is unsigned: Windows SmartScreen shows "Windows protected
your PC" on first install and staff must choose *More info → Run anyway*. The release notes say
when a build is unsigned, and the SHA-256 in the notes is the integrity check.

Signing turns on with no code change once these repository secrets exist:

| Secret | Value |
| --- | --- |
| `WIN_CSC_LINK` | the code-signing certificate as a base64 `.pfx`, or an `https://` link to it |
| `WIN_CSC_KEY_PASSWORD` | its password |

Certificates sold since June 2023 live on hardware or a cloud HSM rather than a `.pfx`; a
cloud-signing service (for example SSL.com eSigner or Azure Artifact Signing) needs its own
signing step instead of these two secrets. That step is added when the certificate is chosen.

## Building on a developer PC

```powershell
npm ci -w pos-desktop -w @pharmaceylon/shared
npm run build -w @pharmaceylon/shared
npm run dist -w pos-desktop          # release\Curalio-POS-Setup-<version>.exe
npm run check:package -w pos-desktop
npm run smoke -w pos-desktop -- --packaged
```

`npm run package -w pos-desktop` builds only the unpacked folder (`release\win-unpacked`),
which is enough for the package check and the smoke test. On Linux, `package` and
`check:package` work, but the NSIS installer needs Wine and the smoke test needs Windows.

## App updates on the counter

Installed counters update from the newest **published** release (drafts are invisible):

- About two minutes after start, and every four hours, the app checks the feed. A newer version
  downloads in the background and is checked against the SHA-512 in `latest.yml`. Once releases
  are signed, electron-builder also records the publisher in the app, and a download signed by
  anyone else is refused.
- Nothing installs on its own, not even when the app closes. *This counter → App updates* shows
  "Version x ready to install". Someone at the counter chooses **Install and restart**, is
  reminded to finish the sale on screen, then **Back up and install**.
- The update waits, and the panel says why, while anything has not reached the server: an
  outage's reconnect drain, offline records not yet accepted, a journal that needs online
  recovery, or online sales and signed actions with no confirmed outcome. The main process checks
  this again at the moment of installing.
- Just before installing, the store is backed up (`before_update`). If that backup fails, the
  update does not start.
- The installer runs silently and reopens the app. Because the app is installed for all users
  (`perMachine`), **Windows asks for an administrator**. If nobody can approve, choose *No*; the
  app has already closed, so open Curalio POS again from the Start menu and install later.
- Shifts, staff sign-ins and the offline journal survive the restart; the startup checks resume
  only verified state.
- Development builds never update. On a test PC that must stay on one version, set the
  environment variable `POS_DISABLE_UPDATES=1`.

## Rolling back

The local store only migrates forward, and an older app refuses a store whose schema is newer
than it knows (`SCHEMA_NEWER_THAN_APP`). So the safe way back is **forward**:

1. **Stop the spread.** Set the bad release back to draft (or delete it). Counters that have not
   downloaded it no longer find it. A counter that already downloaded it keeps offering it until
   the app restarts, so tell branches not to install it.
2. **Ship the fix as a higher version.** Revert the change on `develop`, bump the patch version
   (for example 0.2.0 → 0.2.1) and release it as usual. Counters on the bad version update to it
   like any other release; the updater never installs a lower version.
3. **Only if a counter cannot start at all** on the bad version: install the previous installer by
   hand (from its GitHub release). If the bad version changed the local schema, the old app
   refuses the store. Move the current `data` folder aside, so the app starts on an empty store
   and offers its backups, and restore the `before_update` backup taken just before the update.
   An update only installs once everything has reached the server, so that backup holds no unsent
   sales; sales made on the bad version afterwards may need the journal recovery the app asks
   for. Do this with support on the line.
