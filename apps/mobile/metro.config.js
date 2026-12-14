const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

// Expo's default config plus what crash reports need (M2 #398 Phase 4): each bundle gets a debug
// id so Sentry can match uploaded source maps. Sentry's web-only replay and feedback code is left
// out of the phone bundle.
const config = getSentryExpoConfig(projectRoot, {
  includeWebReplay: false,
  includeWebFeedback: false,
});

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

/**
 * The web and the desktop counter stay on React 18, so the repo root's `node_modules/react` is
 * 18 while this app's own `node_modules/react` is 19. A package npm hoisted to the root (React
 * Query, for one) would otherwise resolve the root copy and the app would load two Reacts
 * ("Invalid hook call"). These packages must be one instance, so they always resolve from here.
 */
const SINGLETONS = [
  "react",
  "react-native",
  "react-dom",
  "expo",
  "expo-router",
  "@tanstack/react-query",
];
const appOrigin = path.join(projectRoot, "package.json");

function isSingleton(moduleName) {
  return SINGLETONS.some((name) => moduleName === name || moduleName.startsWith(`${name}/`));
}

// Sentry's resolver (which leaves its server-only and web-only modules out) runs first, then
// Metro's own.
const sentryResolveRequest = config.resolver.resolveRequest;
const resolveNext = (context, moduleName, platform) =>
  sentryResolveRequest
    ? sentryResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (isSingleton(moduleName)) {
    return resolveNext({ ...context, originModulePath: appOrigin }, moduleName, platform);
  }
  return resolveNext(context, moduleName, platform);
};

module.exports = config;
