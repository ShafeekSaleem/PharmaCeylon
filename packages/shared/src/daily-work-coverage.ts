import { COUNTER_WORK_DAILY_KIND } from "./counter-work";
import { DAILY_WORK_KINDS, type DailyWorkKind } from "./dashboard";

/**
 * W11 #145 coverage matrix: what each surface does with each Daily work kind, so a rollout can't
 * imply every app supports every action.
 *
 * - `available`: the surface lists the task and can take the next step (or open the screen that does).
 * - `count_only`: the desktop counter shows only "N tasks need you on the web" (decision 7 Dec 2026);
 *   no titles, and the step is done on the web.
 * - `planned`: not on this surface yet. The native owner and manager app is built under M2 #398;
 *   its column flips to `available` per kind as its Daily work and approval screens land.
 */
export type DailyWorkSurfaceSupport = "available" | "count_only" | "planned";

export type DailyWorkSurfaceCoverage = Readonly<{
  /** Back office Daily work (single branch and the owner/manager overview). */
  web: DailyWorkSurfaceSupport;
  /** The same web app on a phone browser. */
  mobileWeb: DailyWorkSurfaceSupport;
  /** Desktop POS: the restricted Counter work projection (`GET /counter-work`). */
  desktop: DailyWorkSurfaceSupport;
  /** Native mobile app (Expo). */
  mobileNative: DailyWorkSurfaceSupport;
}>;

const COUNTER_EXECUTED: readonly DailyWorkKind[] = Object.values(COUNTER_WORK_DAILY_KIND);

export const DAILY_WORK_SURFACE_COVERAGE: Readonly<Record<DailyWorkKind, DailyWorkSurfaceCoverage>> =
  Object.fromEntries(
    DAILY_WORK_KINDS.map((kind) => [
      kind,
      {
        web: "available",
        mobileWeb: "available",
        desktop: COUNTER_EXECUTED.includes(kind) ? "available" : "count_only",
        mobileNative: "planned",
      },
    ]),
  ) as Record<DailyWorkKind, DailyWorkSurfaceCoverage>;
