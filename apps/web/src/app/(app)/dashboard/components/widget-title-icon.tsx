import type { ComponentType, ReactNode } from "react";
import {
  IconActivity,
  IconAlertTriangle,
  IconBanknote,
  IconBarChart,
  IconCalendar,
  IconClipboardList,
  IconClock,
  IconCreditCard,
  IconGrid,
  IconHome,
  IconMapPin,
  IconMonitor,
  IconPackage,
  IconPill,
  IconReceipt,
  IconShield,
  IconShoppingBag,
  IconTarget,
  IconTrophy,
  IconTruck,
  IconUsers,
} from "@/components/icons";
import css from "../dashboard.module.css";

type Icon = ComponentType<{ size?: number; strokeWidth?: number }>;

/**
 * Dec 21: every widget title starts with a small icon, so a card's title never reads as the first
 * row of its list. The first rule whose words match the title picks the icon; the order matters
 * ("Supplier payments" is about suppliers before payments).
 */
const RULES: Array<[RegExp, Icon]> = [
  [/deliver|receiving|transfer|supplier|purchase|\bpos\b/i, IconTruck],
  [/counter|connectivity/i, IconMonitor],
  [/waiting/i, IconHome],
  [/target|goal/i, IconTarget],
  [/priorit|to do|approval|stocktake|queue/i, IconClipboardList],
  [/expir|batch/i, IconCalendar],
  [/controlled|interaction|clinical/i, IconShield],
  [/stock|inventory|movement/i, IconPackage],
  [/payment|paid|tender|cash flow/i, IconCreditCard],
  [/money|revenue|business|financial/i, IconBanknote],
  [/reward|loyalty|customer|footfall|cashier|staff/i, IconUsers],
  [/top products|fast moving|frequently|units sold|dispens/i, IconPill],
  [/transactions?/i, IconReceipt],
  [/key figures/i, IconActivity],
  [/branch performance|compare branches|branches/i, IconMapPin],
  [/sales|trend/i, IconBarChart],
  [/late|alert|risk/i, IconAlertTriangle],
  [/shift|today/i, IconClock],
  [/leader|best/i, IconTrophy],
  [/order|basket/i, IconShoppingBag],
];

export function iconForTitle(title: string): Icon {
  return RULES.find(([words]) => words.test(title))?.[1] ?? IconGrid;
}

/** The icon before a widget title, in the same style on every card. */
export function WidgetTitleIcon({
  title,
  icon,
  spaced = false,
}: {
  title: string;
  icon?: ReactNode;
  /** Adds its own gap, for a heading that isn't laid out as a row. */
  spaced?: boolean;
}) {
  const Fallback = iconForTitle(title);
  return (
    <span className={css.panelIcon} aria-hidden="true" data-title-icon={spaced ? "spaced" : ""}>
      {icon ?? <Fallback size={15} />}
    </span>
  );
}
