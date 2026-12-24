"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DISPLAY_LOCALE,
  formatDisplayDateTime,
  type DataImportCheck,
  type DataImportHistoryItem,
  type DataImportIssue,
  type DataImportKind,
  type DataImportResult,
  type DuplicateChoice,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  IconCheck,
  IconDownload,
  IconShield,
  IconUpload,
} from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { apiFetch, apiJson } from "@/lib/auth-client";
import { formatMoney } from "@/lib/money";
import css from "./data-import-page.module.css";

const LABELS: Record<
  DataImportKind,
  { title: string; one: string; many: string; list: string }
> = {
  suppliers: {
    title: "Import suppliers",
    one: "supplier",
    many: "suppliers",
    list: "/suppliers",
  },
  customers: {
    title: "Import customers",
    one: "customer",
    many: "customers",
    list: "/customers",
  },
};

type Filter = "all" | "fix" | "duplicate" | "limit";

/** "LKR 184,250", dropping the cents when there are none, as the board shows it. */
function money(value: string | number): string {
  const text = formatMoney(value);
  return text.endsWith(".00") ? text.slice(0, -3) : text;
}
const STEPS = ["Upload", "Match columns", "Check rows", "Save"] as const;

/** OB1 C, the approved "Import with row checks" board: upload, match columns, check every row,
 * then save what passes. Nothing is saved before the last step, and an import can be undone. */
export function DataImportPage({ kind }: { kind: DataImportKind }) {
  const words = LABELS[kind];
  const base = `/data-import/${kind}`;
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<DataImportCheck | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [decisions, setDecisions] = useState<Record<number, DuplicateChoice>>(
    {},
  );
  /** Rows whose credit limit stays as the file has it (unticked "Raise limit"). */
  const [keepLimits, setKeepLimits] = useState<ReadonlySet<number>>(new Set());
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<"check" | "save" | string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DataImportResult | null>(null);
  const [history, setHistory] = useState<DataImportHistoryItem[]>([]);

  const loadHistory = useCallback(() => {
    void apiJson<DataImportHistoryItem[]>(base)
      .then((rows) => setHistory(Array.isArray(rows) ? rows : []))
      .catch(() => setHistory([]));
  }, [base]);
  useEffect(loadHistory, [loadHistory]);

  function form(extra: Record<string, string> = {}) {
    const body = new FormData();
    body.append("file", file!);
    body.append("mapping", JSON.stringify(mapping));
    for (const [k, v] of Object.entries(extra)) body.append(k, v);
    return body;
  }

  async function runCheck(selected: File | null = file, keepMapping = true) {
    if (!selected) return;
    setBusy("check");
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.append("file", selected);
      if (keepMapping && Object.keys(mapping).length)
        body.append("mapping", JSON.stringify(mapping));
      const next = await apiJson<DataImportCheck>(`${base}/check`, {
        method: "POST",
        body,
      });
      setCheck(next);
      setMapping(next.mapping);
    } catch (cause) {
      setCheck(null);
      setError(
        cause instanceof Error ? cause.message : "Couldn't read that file.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      const saved = await apiJson<DataImportResult>(`${base}/save`, {
        method: "POST",
        body: form({
          decisions: JSON.stringify(decisions),
          keepLimits: JSON.stringify([...keepLimits]),
        }),
      });
      setResult(saved);
      setCheck(null);
      setFile(null);
      loadHistory();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't save the import.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function undo(id: string) {
    setBusy(id);
    setError(null);
    try {
      await apiJson(`${base}/${id}/undo`, { method: "POST" });
      if (result?.importId === id) setResult(null);
      loadHistory();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't undo the import.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function downloadTemplate() {
    const res = await apiFetch(`${base}/template`);
    downloadBlob(await res.blob(), `${kind}-template.csv`);
  }

  function downloadFixes() {
    if (!check) return;
    const rows = check.issues.filter((i) => i.kind === "fix");
    const lines = [
      ["Row", "Name", "Column", "In the file", "Problem"],
      ...rows.map((i) => [String(i.row), i.name, i.column, i.value, i.problem]),
    ];
    downloadBlob(
      new Blob([lines.map((l) => l.map(csvCell).join(",")).join("\n") + "\n"], {
        type: "text/csv",
      }),
      `${kind}-rows-to-fix.csv`,
    );
  }

  const issues = useMemo(() => {
    if (!check) return [];
    const q = query.trim().toLowerCase();
    return check.issues.filter(
      (i) =>
        (filter === "all" || i.kind === filter) &&
        (!q ||
          i.name.toLowerCase().includes(q) ||
          String(i.row) === q ||
          i.value.toLowerCase().includes(q)),
    );
  }, [check, filter, query]);

  const step = result ? 3 : check ? 2 : file ? 1 : 0;
  const fixCount = check?.issues.filter((i) => i.kind === "fix").length ?? 0;
  const dupCount =
    check?.issues.filter((i) => i.kind === "duplicate").length ?? 0;
  const limitCount =
    check?.issues.filter((i) => i.kind === "limit").length ?? 0;
  const openingOwed = Number(check?.openingOwed ?? 0);
  const openingPoints = check?.openingPoints ?? 0;
  const hasOpening = openingOwed > 0 || openingPoints > 0;
  const skippedDuplicates = check
    ? check.issues.filter(
        (i) => i.kind === "duplicate" && decisions[i.row] === "skip",
      ).length
    : 0;
  const toSave = check ? check.ready + check.duplicates - skippedDuplicates : 0;
  const toSkip = check ? check.needFix + skippedDuplicates : 0;
  const mappingChanged = check
    ? JSON.stringify(mapping) !== JSON.stringify(check.mapping)
    : false;

  return (
    <div className={css.page}>
      <PageHeader
        title={words.title}
        description={
          check
            ? `${check.fileName} · ${check.totalRows.toLocaleString(DISPLAY_LOCALE)} rows`
            : `Bring your ${words.many} over from another system. Nothing is saved until you press Save.`
        }
        actions={
          <div className={css.headerActions}>
            <button
              type="button"
              className={css.secondaryButton}
              onClick={() => void downloadTemplate()}
            >
              <IconDownload size={15} /> Download template
            </button>
            {check || result ? (
              <button
                type="button"
                className={css.secondaryButton}
                onClick={() => {
                  setCheck(null);
                  setFile(null);
                  setResult(null);
                  setMapping({});
                  setDecisions({});
                }}
              >
                Start over
              </button>
            ) : null}
          </div>
        }
      />

      <ol className={css.stepper} aria-label="Import steps">
        {STEPS.map((label, index) => (
          <li
            key={label}
            className={
              index < step
                ? css.stepDone
                : index === step
                  ? css.stepNow
                  : css.stepTodo
            }
          >
            <span className={css.dot}>
              {index < step ? <IconCheck size={13} /> : index + 1}
            </span>
            <b>{label}</b>
          </li>
        ))}
      </ol>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {result ? (
        <section className={css.card} aria-label="Saved">
          <div className={css.cardBody}>
            <h2>
              {result.created.toLocaleString(DISPLAY_LOCALE)}{" "}
              {result.created === 1 ? words.one : words.many} saved
            </h2>
            <p className={css.muted}>
              {result.merged
                ? `${result.merged} merged into ones you already had. `
                : ""}
              {result.skipped ? `${result.skipped} skipped. ` : ""}
              {openingSummary(result)}
              You can undo this import for 7 days if nothing has used these{" "}
              {words.many} since.
            </p>
            <div className={css.actions}>
              <a href={words.list} className={css.primaryButton}>
                See {words.many}
              </a>
              {result.created ? (
                <button
                  type="button"
                  className={css.secondaryButton}
                  disabled={busy === result.importId}
                  onClick={() => void undo(result.importId)}
                >
                  Undo this import
                </button>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {!check && !result ? (
        <section className={css.card} aria-label="Upload">
          <label className={css.drop}>
            <IconUpload size={22} />
            <b>{file ? file.name : "Choose an .xlsx or .csv file"}</b>
            <span className={css.muted}>
              One {words.one} per row, with a header row. Up to 5,000 rows.
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              aria-label="File to import"
              onChange={(e) => {
                const next = e.target.files?.[0] ?? null;
                setFile(next);
                setMapping({});
                setDecisions({});
                setKeepLimits(new Set());
                if (next) void runCheck(next, false);
              }}
            />
          </label>
          {busy === "check" ? (
            <p className={css.muted}>Reading the file…</p>
          ) : null}
        </section>
      ) : null}

      {check ? (
        <>
          <section className={css.summary} aria-label="Summary">
            <Tile
              n={check.ready}
              label="Ready to save"
              sub="Saved as they are"
              tone="ok"
            />
            <Tile
              n={check.needFix}
              label="Need a fix"
              sub="Saved only once fixed"
              tone="danger"
            />
            <Tile
              n={check.duplicates}
              label="Possible duplicates"
              sub="You choose: merge or keep both"
              tone="warn"
            />
            {kind === "customers" ? (
              <Tile
                n={money(openingOwed)}
                label="Opening balances"
                sub={
                  check.openingOwedCustomers
                    ? `Owed by ${check.openingOwedCustomers.toLocaleString(DISPLAY_LOCALE)} ${
                        check.openingOwedCustomers === 1
                          ? "customer"
                          : "customers"
                      }`
                    : "Nobody owes anything in this file"
                }
                tone="plain"
              />
            ) : check.openingOwedSuppliers ? (
              <Tile
                n={money(openingOwed)}
                label="Opening amounts owed"
                sub={`Owed to ${check.openingOwedSuppliers.toLocaleString(DISPLAY_LOCALE)} ${
                  check.openingOwedSuppliers === 1 ? "supplier" : "suppliers"
                }`}
                tone="plain"
              />
            ) : null}
          </section>

          <section className={css.card} aria-label="Match columns">
            <div className={css.cardHead}>
              <h2>Match columns</h2>
              <p className={css.muted}>
                Which column in your file holds each detail.
              </p>
            </div>
            <div className={css.mapping}>
              {check.fields.map((field) => (
                <label key={field.key} className={css.mapField}>
                  <span>
                    {field.label}
                    {field.required ? " *" : ""}
                  </span>
                  <select
                    value={mapping[field.key] ?? ""}
                    onChange={(e) =>
                      setMapping((m) => ({
                        ...m,
                        [field.key]: e.target.value || null,
                      }))
                    }
                  >
                    <option value="">Not in the file</option>
                    {check.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {mappingChanged ? (
              <div className={css.cardFoot}>
                <button
                  type="button"
                  className={css.primaryButton}
                  disabled={busy === "check"}
                  onClick={() => void runCheck()}
                >
                  Check rows again
                </button>
              </div>
            ) : null}
          </section>

          <section className={css.card} aria-label="Rows to look at">
            <div className={css.cardHead}>
              <h2>Rows to look at</h2>
              <div className={css.tools}>
                <input
                  type="search"
                  className={css.search}
                  placeholder="Name, phone or row number"
                  aria-label="Search rows"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {(
                  [
                    ["all", "All", check.issues.length],
                    ["fix", "Need a fix", fixCount],
                    ["duplicate", "Duplicates", dupCount],
                    ...(limitCount
                      ? ([["limit", "Credit limits", limitCount]] as const)
                      : []),
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    className={filter === key ? css.chipOn : css.chip}
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                  >
                    {label} · {count}
                  </button>
                ))}
              </div>
            </div>
            {check.issues.length === 0 ? (
              <p className={css.empty}>Every row is ready to save.</p>
            ) : (
              <div className={css.tableWrap}>
                <table className={css.table}>
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>
                        {words.one === "customer" ? "Customer" : "Supplier"}
                      </th>
                      <th>Column</th>
                      <th>In the file</th>
                      <th>Problem</th>
                      <th className={css.right}>What to do</th>
                    </tr>
                  </thead>
                  <tbody>
                    {issues.map((issue) => (
                      <IssueRow
                        key={`${issue.row}-${issue.column}-${issue.kind}`}
                        issue={issue}
                        choice={decisions[issue.row] ?? "merge"}
                        onChoice={(choice) =>
                          setDecisions((d) => ({ ...d, [issue.row]: choice }))
                        }
                        raise={!keepLimits.has(issue.row)}
                        onRaise={(raise) =>
                          setKeepLimits((rows) => {
                            const next = new Set(rows);
                            if (raise) next.delete(issue.row);
                            else next.add(issue.row);
                            return next;
                          })
                        }
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className={css.tableFoot}>
              {issues.length} of {check.issues.length} rows · nothing is saved
              until you press Save
            </p>
          </section>

          <section className={css.card} aria-label="How saving works">
            <div className={css.note}>
              <IconShield size={20} />
              {hasOpening && kind === "suppliers" ? (
                <div>
                  <b>What you owe is recorded as an opening invoice</b>
                  <p className={css.muted}>
                    {money(openingOwed)} arrives as one opening invoice per
                    supplier, dated as the file says or today, in the audit log.
                    Pay it like any other invoice; it never counts as a
                    delivery. Merging only fills details a saved supplier is
                    missing. You can undo the whole import for 7 days if nothing
                    has been ordered from or paid to these suppliers since.
                  </p>
                </div>
              ) : hasOpening ? (
                <div>
                  <b>Opening balances are recorded as their own entries</b>
                  <p className={css.muted}>
                    {[
                      openingOwed > 0 ? `${money(openingOwed)} owed` : null,
                      openingPoints > 0
                        ? `${openingPoints.toLocaleString(DISPLAY_LOCALE)} rewards points`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" and ")}{" "}
                    arrive as one opening entry per customer, dated as the file
                    says or today, in the audit log. They are never counted as
                    sales.
                    {openingPoints > 0
                      ? " Points reach a customer once they are a rewards member; members already signed up get them straight away."
                      : ""}{" "}
                    Merging only fills details a saved customer is missing. You
                    can undo the whole import for 7 days if nothing has been
                    sold to or paid by these customers since.
                  </p>
                </div>
              ) : (
                <div>
                  <b>Every import is kept in the audit log</b>
                  <p className={css.muted}>
                    Merging only fills details the saved {words.one} is missing;
                    it never overwrites. You can undo the whole import for 7
                    days if nothing has used these {words.many} since.
                  </p>
                </div>
              )}
            </div>
          </section>

          <div className={css.footer}>
            {fixCount ? (
              <button
                type="button"
                className={css.secondaryButton}
                onClick={downloadFixes}
              >
                Download the {check.needFix} rows to fix
              </button>
            ) : null}
            <label className={css.secondaryButton}>
              Upload fixed file
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className={css.hiddenInput}
                aria-label="Upload fixed file"
                onChange={(e) => {
                  const next = e.target.files?.[0] ?? null;
                  if (!next) return;
                  setFile(next);
                  setDecisions({});
                  setKeepLimits(new Set());
                  void runCheck(next, true);
                }}
              />
            </label>
            <button
              type="button"
              className={css.primaryButton}
              disabled={busy === "save" || toSave === 0 || mappingChanged}
              onClick={() => void save()}
            >
              {busy === "save"
                ? "Saving…"
                : toSkip
                  ? `Save ${toSave.toLocaleString(DISPLAY_LOCALE)} now, skip ${toSkip}`
                  : `Save ${toSave.toLocaleString(DISPLAY_LOCALE)}`}
            </button>
          </div>
        </>
      ) : null}

      {history.length ? (
        <section className={css.card} aria-label="Earlier imports">
          <div className={css.cardHead}>
            <h2>Earlier imports</h2>
          </div>
          <ul className={css.history}>
            {history.map((item) => (
              <li key={item.id}>
                <span>
                  <b>{item.fileName}</b>
                  <small>
                    {formatDisplayDateTime(item.createdAt)} ·{" "}
                    {item.createdByName} · {item.created} saved
                    {item.merged ? `, ${item.merged} merged` : ""}
                    {item.skipped ? `, ${item.skipped} skipped` : ""}
                  </small>
                </span>
                {item.undoneAt ? (
                  <span className={css.muted}>Undone</span>
                ) : item.undoUntil ? (
                  <button
                    type="button"
                    className={css.linkButton}
                    disabled={busy === item.id}
                    onClick={() => void undo(item.id)}
                  >
                    Undo
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Tile({
  n,
  label,
  sub,
  tone,
}: {
  n: number | string;
  label: string;
  sub: string;
  tone: "ok" | "danger" | "warn" | "plain";
}) {
  return (
    <div className={css.tile}>
      <span
        className={
          tone === "ok"
            ? css.nOk
            : tone === "danger"
              ? css.nDanger
              : tone === "warn"
                ? css.nWarn
                : css.nPlain
        }
      >
        {typeof n === "number" ? n.toLocaleString(DISPLAY_LOCALE) : n}
      </span>
      <b>{label}</b>
      <small>{sub}</small>
    </div>
  );
}

function IssueRow({
  issue,
  choice,
  onChoice,
  raise,
  onRaise,
}: {
  issue: DataImportIssue;
  choice: DuplicateChoice;
  onChoice: (choice: DuplicateChoice) => void;
  raise: boolean;
  onRaise: (raise: boolean) => void;
}) {
  return (
    <tr>
      <td>{issue.row}</td>
      <td>{issue.name}</td>
      <td>{issue.column}</td>
      <td className={css.value}>
        {issue.kind === "limit" ? money(issue.value) : issue.value || "(blank)"}
      </td>
      <td className={issue.kind === "fix" ? css.problemFix : css.problemDup}>
        {issue.problem}
      </td>
      <td className={css.right}>
        {issue.kind === "fix" ? (
          <span className={css.muted}>Fix in file</span>
        ) : issue.kind === "limit" ? (
          <label className={css.raise}>
            <input
              type="checkbox"
              checked={raise}
              onChange={(e) => onRaise(e.target.checked)}
            />
            Raise limit to {money(issue.raiseLimitTo ?? issue.value)}
          </label>
        ) : (
          <select
            aria-label={`What to do with row ${issue.row}`}
            value={choice}
            onChange={(e) => onChoice(e.target.value as DuplicateChoice)}
          >
            <option value="merge">
              Merge with {issue.duplicateOf?.label ?? "the match"}
            </option>
            <option value="keep">Keep both</option>
            <option value="skip">Skip this row</option>
          </select>
        )}
      </td>
    </tr>
  );
}

/** What the saved import did with opening balances, in a sentence or two. */
function openingSummary(result: DataImportResult): string {
  const parts: string[] = [];
  if (result.openingCustomers)
    parts.push(
      `Opening balances of ${money(result.openingOwed ?? 0)} recorded for ${result.openingCustomers} ${
        result.openingCustomers === 1 ? "customer" : "customers"
      }. `,
    );
  if (result.openingSuppliers)
    parts.push(
      `Opening amounts of ${money(result.openingOwed ?? 0)} owed to ${result.openingSuppliers} ${
        result.openingSuppliers === 1 ? "supplier" : "suppliers"
      } recorded, each as an invoice to pay. `,
    );
  if (result.openingPointsPosted)
    parts.push(
      `${result.openingPointsPosted.toLocaleString(DISPLAY_LOCALE)} rewards points added to members. `,
    );
  if (result.openingPointsWaiting)
    parts.push(
      `${result.openingPointsWaiting.toLocaleString(DISPLAY_LOCALE)} points will be added as those customers join rewards. `,
    );
  if (result.openingAlreadySet)
    parts.push(
      `${result.openingAlreadySet} already had an opening balance, so the file's was left out. `,
    );
  return parts.join("");
}

function csvCell(value: string) {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
