const path = require("path");

const here = (...parts) => path.join(__dirname, ...parts);

/**
 * Unit tests for the mobile app (M2 #398). `jest-expo` mocks the native modules.
 *
 * React 19 lives in this app's own node_modules while the repo root keeps React 18 for the web
 * and the desktop counter, so React and React Native always resolve from here (see the same
 * rule in metro.config.js). `@pharmaceylon/shared` is read from its source, like the typecheck.
 */
module.exports = {
  preset: "jest-expo/android",
  roots: ["<rootDir>/src"],
  testMatch: ["**/*.test.ts", "**/*.test.tsx"],
  moduleNameMapper: {
    "^react$": here("node_modules/react"),
    "^react/(.*)$": here("node_modules/react/$1"),
    "^react-native$": here("node_modules/react-native"),
    "^@pharmaceylon/shared$": here("../../packages/shared/src/index.ts"),
  },
  // npm nests some of expo's own packages under expo (expo-modules-core, for one) because the
  // root's React 18 can't satisfy them; jest-expo's setup still needs to find them.
  modulePaths: [here("node_modules/expo/node_modules")],
  // The swipe rows (Dec 16) need gesture-handler's own stand-ins for its native parts.
  setupFiles: [here("node_modules/react-native-gesture-handler/jestSetup.js")],
  clearMocks: true,
};
