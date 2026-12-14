import { apiJson } from "@/lib/auth-client";

/** OB1 D3: the go-live check, read from the system each time it is asked for. */
export type GoLiveCheckRow = {
  key: string;
  label: string;
  status: "passed" | "missing" | "warn";
  detail: string;
  href?: string;
};

export type GoLiveReport = {
  branch: { id: string; name: string };
  state: "not_live" | "live" | "fallback";
  liveSince: string | null;
  mustPass: GoLiveCheckRow[];
  goodToHave: GoLiveCheckRow[];
  canGoLive: boolean;
  checkedAt: string;
};

export const goLiveApi = {
  report: () => apiJson<GoLiveReport>("/setup/go-live"),
  goLive: () => apiJson<GoLiveReport>("/setup/go-live", { method: "POST" }),
};

export function passedText(rows: GoLiveCheckRow[]): string {
  const passed = rows.filter((r) => r.status === "passed").length;
  return `${passed} of ${rows.length} passed`;
}

/** The link on a row: fix what blocks, look at what only warns. */
export function rowAction(row: GoLiveCheckRow): string | null {
  if (!row.href || row.status === "passed") return null;
  return row.status === "missing" ? "Fix" : "Details";
}
