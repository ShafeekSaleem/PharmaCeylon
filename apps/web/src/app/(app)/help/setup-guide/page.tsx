import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { SETUP_GUIDE } from "@/lib/setup-guide";
import css from "./setup-guide.module.css";

/**
 * OB1 E3: the owner's setup guide, linked from every page's help panel. Plain reading, in the
 * order Get started walks through setup, with a link from each stage to the page that does it.
 */
export default function SetupGuidePage() {
  return (
    <>
      <PageHeader
        title="Setup guide"
        description="Everything between signing up and your first real sale, in order."
      />
      <div className={css.layout}>
        <nav className={css.toc} aria-label="Guide sections">
          <ol>
            {SETUP_GUIDE.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.title}</a>
              </li>
            ))}
          </ol>
        </nav>
        <div className={css.sections}>
          {SETUP_GUIDE.map((s) => (
            <section
              key={s.id}
              id={s.id}
              className={css.card}
              aria-labelledby={`${s.id}-h`}
            >
              <h2 id={`${s.id}-h`} className={css.heading}>
                {s.title}
              </h2>
              {s.paragraphs.map((p) => (
                <p key={p} className={css.para}>
                  {p}
                </p>
              ))}
              {s.links && (
                <div className={css.links}>
                  {s.links.map((l) => (
                    <Link key={l.href} href={l.href} className={css.link}>
                      {l.label}
                    </Link>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
