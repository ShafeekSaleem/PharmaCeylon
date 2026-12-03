"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert } from "@/components/alert";
import { ActionButton } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import type { StocktakeListItem } from "../../types";
import { CountSheet } from "./count-sheet";
import css from "./sheet.module.css";

/** A printable count sheet for one stocktake (D-W3, W5 #67). */
export default function StocktakeCountSheetPage() {
  const { id } = useParams<{ id: string }>();
  const [row, setRow] = useState<StocktakeListItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiJson<StocktakeListItem>(`/stocktakes/${id}`)
      .then(setRow)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load the stocktake"));
  }, [id]);

  return (
    <div className={css.page}>
      <div className={css.toolbar}>
        <Link href={`/stocktakes/${id}`}>Back to the stocktake</Link>
        <ActionButton onClick={() => window.print()} disabled={!row}>
          Print
        </ActionButton>
      </div>
      {error ? <Alert variant="error">{error}</Alert> : null}
      {row ? <CountSheet stocktake={row} /> : null}
    </div>
  );
}
