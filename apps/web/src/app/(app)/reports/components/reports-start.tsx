"use client";

import {
  IconBarChart,
  IconClipboardList,
  IconMonitor,
  IconUpload,
} from "@/components/icons";
import {
  StartTiles,
  usePracticeExampleTile,
  type StartTile,
} from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { useRoleAccess } from "@/lib/use-role-access";
import css from "./reports-start.module.css";

/**
 * OB1 E1, the approved empty-state board applied to Reports: before anything has been sold,
 * stocked or ordered in this scope, every report would be an empty chart, so offer the ways to
 * get the first figures in instead.
 */
export function ReportsStart({ wholePharmacy }: { wholePharmacy: boolean }) {
  const { permissionKeys } = usePermissions();
  const { canAccess } = useRoleAccess();
  const runsSetup = canAccess(["owner", "manager"]);
  const exampleTile = usePracticeExampleTile();

  const tiles: StartTile[] = [
    ...(permissionKeys.includes("products.import")
      ? [
          {
            key: "stock",
            icon: <IconUpload size={20} />,
            title: "Bring in your opening stock",
            description: "From an Excel or CSV file, with batches and expiry",
            href: "/products/import?mode=stage",
          },
        ]
      : []),
    ...(runsSetup
      ? [
          {
            key: "counter",
            icon: <IconMonitor size={20} />,
            title: "Set up a counter",
            description: "Sales made there show up here",
            href: "/settings/counters",
          },
        ]
      : []),
    ...(permissionKeys.includes("purchasing.manage")
      ? [
          {
            key: "order",
            icon: <IconClipboardList size={20} />,
            title: "Start an order",
            description: "Purchases and supplier reports fill from here",
            href: "/purchasing",
          },
        ]
      : []),
    ...exampleTile,
  ];

  return (
    <section className={css.panel} aria-label="No reports yet">
      <span className={css.badge} aria-hidden>
        <IconBarChart size={26} />
      </span>
      <h2 className={css.title}>Nothing to report yet</h2>
      <p className={css.desc}>
        Reports fill in once {wholePharmacy ? "your pharmacy" : "this branch"}{" "}
        has stock, sales or orders. Sales, profit, stock and purchasing reports
        all appear here from the first figures.
      </p>
      <StartTiles label="Ways to get your first figures" tiles={tiles} />
    </section>
  );
}
