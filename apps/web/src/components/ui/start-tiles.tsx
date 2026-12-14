import Link from "next/link";
import type { ReactNode } from "react";
import { IconSparkles } from "@/components/icons";
import { isPracticeUser } from "@/lib/practice-api";
import { useAuth } from "@/lib/use-auth";
import styles from "./start-tiles.module.css";

export type StartTile = {
  key: string;
  icon: ReactNode;
  title: string;
  description: string;
  /** A page to go to, or `onClick` for something on this page (a form, say). */
  href?: string;
  onClick?: () => void;
};

/**
 * OB1 E1, the approved empty-state board: when a list is empty because nothing has been added
 * yet (not because a filter hides it), offer the ways to fill it as tiles.
 */
export function StartTiles({
  tiles,
  label,
}: {
  tiles: StartTile[];
  label: string;
}) {
  if (!tiles.length) return null;
  return (
    <div className={styles.tiles} role="group" aria-label={label}>
      {tiles.map((tile) => {
        const body = (
          <>
            <span className={styles.icon} aria-hidden>
              {tile.icon}
            </span>
            <span className={styles.title}>{tile.title}</span>
            <span className={styles.desc}>{tile.description}</span>
          </>
        );
        return tile.href ? (
          <Link key={tile.key} href={tile.href} className={styles.tile}>
            {body}
          </Link>
        ) : (
          <button
            key={tile.key}
            type="button"
            className={styles.tile}
            onClick={tile.onClick}
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}

/** "See an example" opens the practice pharmacy; inside it, there is nothing to open. */
export function usePracticeExampleTile(): StartTile[] {
  const { user } = useAuth();
  if (isPracticeUser(user)) return [];
  return [
    {
      key: "example",
      icon: <IconSparkles size={20} />,
      title: "See an example",
      description: "Open the practice pharmacy",
      href: "/practice",
    },
  ];
}
