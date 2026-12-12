const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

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

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (isSingleton(moduleName)) {
    return context.resolveRequest(
      { ...context, originModulePath: appOrigin },
      moduleName,
      platform,
    );
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
