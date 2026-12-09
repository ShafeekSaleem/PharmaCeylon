import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "../../../../web/src/app/globals.css";
import "./tokens.css";
import "./shell.css";
import { App } from "./App";
import { ScreenshotShell } from "./ScreenshotShell";
import {
  appShot,
  installAppFixture,
  installReconnectFixture,
  reconnectShot,
} from "./ScreenshotReconnect";

// P4 #50, slice 4c: the real App on fixture answers (`?reconnect=drain`, …).
const reconnect = reconnectShot(window.location.search);
if (reconnect) installReconnectFixture(reconnect);
// T1 #275: the real App signed in, locked or unenrolled (`?app=online|custom|unenrolled`).
const app = appShot(window.location.search);
if (app) installAppFixture(app);

function ThemeFromQuery() {
  useEffect(() => {
    const theme = new URLSearchParams(window.location.search).get("theme");
    if (theme === "light" || theme === "dark")
      document.documentElement.dataset.theme = theme;
  }, []);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeFromQuery />
    {reconnect || app ? <App /> : <ScreenshotShell />}
  </StrictMode>,
);
