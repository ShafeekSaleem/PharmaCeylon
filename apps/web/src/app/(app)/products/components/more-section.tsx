"use client";

import type { ReactNode } from "react";
import { IconChevronDown } from "@/components/icons";
import css from "./product-record.module.css";

/** A part of a form most people never open, and what is in it. */
export function MoreSection({
  title,
  sub,
  icon,
  showLink,
  open,
  children,
}: {
  title: string;
  sub: string;
  icon?: ReactNode;
  /** "Show" and "Hide" in place of the arrow. */
  showLink?: boolean;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className={css.more} open={open}>
      <summary>
        {icon ? <span className={css.cardHeadIcon}>{icon}</span> : null}
        <span className={css.cardHeadText}>
          <span className={css.optionTitle}>{title}</span>
          <span className={css.optionSub}>{sub}</span>
        </span>
        {showLink ? (
          <span className={css.moreAction}>
            <span className={css.moreShow}>Show</span>
            <span className={css.moreHide}>Hide</span>
          </span>
        ) : (
          <IconChevronDown size={16} className={css.moreChevron} aria-hidden />
        )}
      </summary>
      <div className={css.moreBody}>{children}</div>
    </details>
  );
}
