# CLAUDE.md — apps/mobile

This file provides guidance to Claude Code when working in `apps/mobile`.

## Status

The owner and manager app from epic M2 #398 (Android first; iPhone later from the same code).
Phase 0 (foundations) is in: Expo SDK 58, Expo Router, a typed API client with TanStack Query,
and secure storage for the refresh token. The only screen is a placeholder (`app/index.tsx`);
sign in and the tab bar come in Phase 1. The approved mockups and owner decisions are linked from
the epic. Owners and managers only, and no counter jobs on the phone (no selling, dispensing,
receiving or stock moves): revised D10 in `docs/POS_V1_CONTRACT.md` stays as it is.

## Layout

```
app/               Expo Router screens (file-based routes); _layout.tsx holds the providers
src/api/           client.ts (bearer fetch client), query-client.ts, permissions.ts, idempotency.ts
src/auth/          session.ts (access token + branch, memory only), secure-store.ts (refresh token)
src/theme.ts       the web back office's colour tokens
```

## Commands

```bash
npm run dev            # expo start --offline
npm run dev:online     # expo start (physical device via Expo Go/tunnel)
npm run android
npm run lint           # eslint (eslint-config-expo) + tsc --noEmit
npm run build          # tsc --noEmit
npm test               # jest (jest-expo/android preset)
npm run check:bundle   # full Android bundle with expo export, as CI runs it
npm run check:deps     # expo install --check: versions match the SDK
```

Set `EXPO_PUBLIC_API_BASE_URL` to the API's `/api/v1` root (`.env` locally, per profile in EAS).
Without it the app calls `http://10.0.2.2:3001/api/v1`, the Android emulator's alias for the
developer's machine. Signed builds use `eas.json` (`preview` APK, `production` app bundle); the
EAS project itself is linked with `eas init` by someone signed in to the Expo account.

## Rules

- Calls go through `src/api/client.ts`: bearer token, `x-branch-id` (none means all branches),
  `Idempotency-Key` on decisions, and the shared `ApiError` from `@pharmaceylon/shared`.
- The access token stays in memory; only the refresh token is stored, in `expo-secure-store`.
- Decisions (approve, reject) are never retried automatically; reads retry only on no
  connection, timeouts and server errors.
- API error copy, idempotency keys and permission checks come from `@pharmaceylon/shared`, the
  same helpers the web uses. Don't copy them into the app.
- Upgrade Expo with `npx expo install expo@<version> --fix`, never by bumping `expo`,
  `react-native` or `react` alone.

## Monorepo notes

The web and the desktop counter stay on React 18, so the repo root keeps React 18 and this app
has React 19 in its own `node_modules`. `metro.config.js` and `jest.config.js` both resolve
React (and the other singletons) from this app so a package hoisted to the root can't load the
second copy. npm also nests some of Expo's own packages under `node_modules/expo/node_modules`;
`babel-preset-expo` is a direct dev dependency for that reason, and `jest.config.js` adds that
folder to `modulePaths`.
