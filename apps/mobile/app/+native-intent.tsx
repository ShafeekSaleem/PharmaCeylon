import { homeOpening, homeTargetOf } from "../src/home";

/**
 * Phone plan Phase 4 item 4: a home screen shortcut or the widget opens the app with
 * `pharmaceylon://open/<target>`. The target waits in `homeOpening` until the tabs are showing
 * and the app is unlocked (the tabs layout opens it), so the phone lock is never skipped. The app
 * itself goes to its start, which is the unlock screen when a sign-in is kept. Any other link is
 * left as it is.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const target = homeTargetOf(path);
  if (!target) return path;
  homeOpening.open(target);
  return "/";
}
