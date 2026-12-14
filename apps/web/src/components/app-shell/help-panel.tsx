"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { IconChevronDown, IconInfo, IconX } from "@/components/icons";
import {
  helpForPath,
  isHelpShortcut,
  SETUP_GUIDE_HREF,
} from "@/lib/help-content";
import shellStyles from "./app-shell.module.css";
import styles from "./help-panel.module.css";

/**
 * Page help (Epic OB1 #428, E2): a panel on the right with a few short topics for the page you
 * are on. Opens from the top-bar button or the "?" key (not while typing), closes on Escape or
 * the close button. Following one of its links closes it, so it never sits over the page it opened.
 */
export function HelpPanel() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const help = helpForPath(pathname);

  useEffect(() => {
    setExpanded(null);
  }, [pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isHelpShortcut(event)) {
        event.preventDefault();
        setOpen((v) => !v);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  const label = open ? "Close help" : "Help for this page (?)";

  return (
    <>
      <button
        type="button"
        className={`${shellStyles.iconBtn} ${open ? shellStyles.iconBtnActive : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-label={label}
        aria-expanded={open}
        data-tooltip={label}
      >
        <IconInfo size={16} />
      </button>
      {open && (
        <aside className={styles.panel} aria-labelledby={headingId}>
          <div className={styles.head}>
            <h2 id={headingId} className={styles.title}>
              Help · {help.page}
            </h2>
            <button
              ref={closeRef}
              type="button"
              className={styles.close}
              onClick={() => setOpen(false)}
              aria-label="Close help"
            >
              <IconX size={16} />
            </button>
          </div>
          <ul className={styles.topics}>
            {help.topics.map((topic, i) => {
              const isOpen = expanded === i;
              const bodyId = `${headingId}-t${i}`;
              return (
                <li key={topic.title} className={styles.topic}>
                  <button
                    type="button"
                    className={styles.topicBtn}
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    onClick={() => setExpanded(isOpen ? null : i)}
                  >
                    <span className={styles.topicText}>
                      <span className={styles.topicTitle}>{topic.title}</span>
                      <span className={styles.topicSummary}>
                        {topic.summary}
                      </span>
                    </span>
                    <IconChevronDown
                      size={16}
                      className={isOpen ? styles.chevronOpen : styles.chevron}
                    />
                  </button>
                  {isOpen && (
                    <div id={bodyId} className={styles.body}>
                      {topic.body.map((p) => (
                        <p key={p}>{p}</p>
                      ))}
                      {topic.link && (
                        <Link
                          href={topic.link.href}
                          className={styles.link}
                          onClick={() => setOpen(false)}
                        >
                          {topic.link.label}
                        </Link>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className={styles.foot}>
            Press <kbd className={styles.kbd}>?</kbd> on any page to open its
            help.{" "}
            <Link
              href={SETUP_GUIDE_HREF}
              className={styles.link}
              onClick={() => setOpen(false)}
            >
              Full setup guide
            </Link>
          </div>
        </aside>
      )}
    </>
  );
}
