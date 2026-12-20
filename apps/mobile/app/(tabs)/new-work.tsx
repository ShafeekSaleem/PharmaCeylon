import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import type { TenantBranch } from "../../src/api";
import { t } from "../../src/i18n";
import { useScope } from "../../src/scope";
import { LoadProblem } from "../../src/ui/bits";
import { AskForm } from "../../src/work/forms/AskForm";
import { type Done, DoneNote, Frame, goBack, type Prefill } from "../../src/work/forms/common";
import { PurchaseOrderForm } from "../../src/work/forms/PurchaseOrderForm";
import { SendForm } from "../../src/work/forms/SendForm";
import { StocktakeForm } from "../../src/work/forms/StocktakeForm";
import { TodoForm } from "../../src/work/forms/TodoForm";
import { isNewKind, NEW_TITLES, type NewKind } from "../../src/work/new-work";
import { workWords as words } from "../../src/work/work.words";

function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * "+ New" on Work (Daily work plan, phase 3): a purchase order, stock sent to a branch, stock
 * asked from a branch, or a stocktake, for one branch. Each form starts filled from stock levels
 * (five products at most), and every line can be changed, removed or added. The server checks
 * permission and every amount again. Each form is its own file in src/work/forms; this screen
 * picks one from the `kind` param and shows the done note after it saves.
 */
export default function NewWorkScreen() {
  const params = useLocalSearchParams<{
    kind: string;
    branch: string;
    supplier?: string;
    request?: string;
    to?: string;
    toName?: string;
    product?: string;
    name?: string;
    qty?: string;
  }>();
  const kind = param(params.kind);
  const { branches } = useScope();
  const branch = branches.find((entry) => entry.id === param(params.branch)) ?? null;
  const toId = param(params.to);
  const productId = param(params.product);
  const prefill: Prefill = {
    supplier: param(params.supplier) || null,
    request: param(params.request) || null,
    to: toId ? { id: toId, name: param(params.toName) || t(words.otherBranch) } : null,
    product: productId
      ? {
          id: productId,
          name: param(params.name) || t(words.productFallback),
          qty: Number(param(params.qty)) || 1,
        }
      : null,
  };

  if (!isNewKind(kind) || !branch) {
    return (
      <Frame title={t(words.menuTitle)}>
        <LoadProblem message={t(words.linkIncomplete)} onRetry={goBack} />
      </Frame>
    );
  }
  const prefillKey = [prefill.supplier, prefill.request, toId, productId].join(":");
  return (
    <NewWork
      key={`${kind}:${branch.id}:${prefillKey}`}
      kind={kind}
      branch={branch}
      prefill={prefill}
    />
  );
}

function NewWork({
  kind,
  branch,
  prefill,
}: {
  kind: NewKind;
  branch: TenantBranch;
  prefill: Prefill;
}) {
  const [done, setDone] = useState<Done | null>(null);
  if (done) {
    return (
      <Frame title={NEW_TITLES[kind]} reference={branch.name}>
        <DoneNote done={done} />
      </Frame>
    );
  }
  switch (kind) {
    case "po":
      return <PurchaseOrderForm branch={branch} prefill={prefill} onDone={setDone} />;
    case "send":
      return <SendForm branch={branch} prefill={prefill} onDone={setDone} />;
    case "ask":
      return <AskForm branch={branch} onDone={setDone} />;
    case "stocktake":
      return <StocktakeForm branch={branch} onDone={setDone} />;
    case "todo":
      return <TodoForm branch={branch} onDone={setDone} />;
  }
}
