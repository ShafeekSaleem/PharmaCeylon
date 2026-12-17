import { Feather } from "@expo/vector-icons";
import {
  type DailyWorkAssigneeCandidate,
  dayKey,
  dueDateChoices,
  expectedOnChoices,
  orderSupplierPicks,
  PO_PURPOSE_LABELS,
  PO_PURPOSE_NOTE_MAX,
  PO_PURPOSES,
  type PoPurpose,
  pickBatchesFefo,
  poDraftTotal,
  poPurposeProblem,
  STOCK_REQUEST_TEXT_MAX,
  STOCKTAKE_CHOICES,
  type StocktakeChoice,
  stocktakeProblem,
  stocktakeTitle,
  TRANSFER_REASONS,
  type TransferReason,
  transferNotes,
  WORK_TODO_NOTE_MAX,
  WORK_TODO_TITLE_MAX,
  WORK_WEEKDAY_SHORT,
  workDueChoices,
} from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, isNetworkError, myPermissionsQuery, type TenantBranch } from "../../src/api";
import { NETWORK_ERROR_MESSAGE } from "../../src/api/client";
import { askedOfBranchQuery, stockRequestKeys } from "../../src/api/stock-requests";
import {
  askBranchForLines,
  createPurchaseOrder,
  createStocktake,
  createTransfer,
  peopleForKindQuery,
  productBatches,
  reorderForSupplierQuery,
  shortStockQuery,
  supplierPicksQuery,
  supplierPricesQuery,
} from "../../src/api/work-create";
import { createRoutine, createTodo } from "../../src/api/work-todos";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { Button } from "../../src/ui/Button";
import { LoadProblem } from "../../src/ui/bits";
import { formatMoney } from "../../src/ui/format";
import {
  askCandidates,
  askResultText,
  expiringLine,
  type FormLine,
  isNewKind,
  lineFromSearch,
  managesBranch,
  MONTH_DAY_OPTIONS,
  NEW_TITLES,
  type NewKind,
  poCandidates,
  poCreatedText,
  REPEAT_OPTIONS,
  type RepeatChoice,
  requestLine,
  sendCandidates,
  shortBatchText,
  todoAddedText,
  todoProblem,
} from "../../src/work/new-work";
import {
  ChipRow,
  Field,
  FormInput,
  LineList,
  ProductSearch,
  useFormLines,
} from "../../src/work/NewWorkParts";
import { pickerLine, pickerName, pickerRows } from "../../src/work/presentation";

function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/daily-work");
}

function errorText(failure: unknown, fallback: string): string {
  if (isNetworkError(failure)) return NETWORK_ERROR_MESSAGE;
  return failure instanceof Error && failure.message ? failure.message : fallback;
}

type Done = { text: string; approve: (() => void) | null };

/**
 * Phase 3b: what a suggestion fills in. `supplier` starts a purchase order at that supplier;
 * `request` answers another branch's stock request; `to`, `product`, `name` and `qty` send one
 * expiring product to a busier branch (from the expiry plan).
 */
type Prefill = {
  supplier: string | null;
  request: string | null;
  to: { id: string; name: string } | null;
  product: { id: string; name: string; qty: number } | null;
};

/**
 * "+ New" on Work (Daily work plan, phase 3): a purchase order, stock sent to a branch, stock
 * asked from a branch, or a stocktake, for one branch. Each form starts filled from stock levels
 * (five products at most), and every line can be changed, removed or added. The server checks
 * permission and every amount again.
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
    to: toId ? { id: toId, name: param(params.toName) || "the other branch" } : null,
    product: productId
      ? {
          id: productId,
          name: param(params.name) || "Product",
          qty: Number(param(params.qty)) || 1,
        }
      : null,
  };

  if (!isNewKind(kind) || !branch) {
    return (
      <Frame title="New">
        <LoadProblem message="This link is incomplete." onRetry={goBack} />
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
      return <PoForm branch={branch} prefill={prefill} onDone={setDone} />;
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

const PRIORITIES = [
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
] as const;
type Priority = (typeof PRIORITIES)[number]["value"];

const PURPOSE_OPTIONS = PO_PURPOSES.map((value) => ({ value, label: PO_PURPOSE_LABELS[value] }));

function PoForm({
  branch,
  prefill,
  onDone,
}: {
  branch: TenantBranch;
  prefill: Prefill;
  onDone: (done: Done) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const permissions = useQuery(myPermissionsQuery(api, branch.id));
  const suppliers = useQuery(supplierPicksQuery(api, branch.id));
  const ordered = suppliers.data ? orderSupplierPicks(suppliers.data) : [];
  // Phase 3b: "Create order" on a reorder suggestion starts at its supplier.
  const [supplierId, setSupplierId] = useState<string | null>(prefill.supplier);
  const supplier = ordered.find((entry) => entry.id === supplierId) ?? ordered[0] ?? null;
  const reorder = useQuery({
    ...reorderForSupplierQuery(api, branch.id, supplier?.id ?? ""),
    enabled: supplier !== null,
  });
  const prices = useQuery({
    ...supplierPricesQuery(api, branch.id, supplier?.id ?? ""),
    enabled: supplier !== null,
  });
  const priceMap = prices.data;
  // The API refuses a line with no supplier price, so only priced products are offered.
  const candidates =
    reorder.data && priceMap
      ? poCandidates(reorder.data.filter((item) => priceMap.has(item.productId)))
      : undefined;
  const form = useFormLines(supplier?.id ?? "", candidates);

  const [purpose, setPurpose] = useState<PoPurpose | null>(
    prefill.supplier ? "restock_low_stock" : null,
  );
  const [purposeNote, setPurposeNote] = useState("");
  const [choicesAt] = useState(() => Date.now());
  const dates = expectedOnChoices(supplier?.leadTimeDays ?? 1, choicesAt, branch.timezone);
  const [expectedPick, setExpectedPick] = useState<string | null>(null);
  const expectedOn = dates.choices.some((choice) => choice.date === expectedPick)
    ? expectedPick
    : dates.pick;
  const [priority, setPriority] = useState<Priority>("normal");
  const [notes, setNotes] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const total = poDraftTotal(
    form.lines.map((line) => {
      const price = priceMap?.get(line.productId);
      return {
        productId: line.productId,
        qty: line.qty,
        unitCost: price?.unitCost ?? null,
        discountPercent: price?.discountPercent ?? 0,
      };
    }),
  );
  const purposeProblem = poPurposeProblem(purpose, purposeNote);
  const blocked =
    supplier === null
      ? "Pick a supplier."
      : form.lines.length === 0
        ? "Add at least one product."
        : purposeProblem;

  const create = useMutation({
    mutationFn: (submit: boolean) =>
      createPurchaseOrder(api, branch.id, {
        supplierId: supplier!.id,
        purpose: purpose!,
        purposeNote: purpose === "other" ? purposeNote : "",
        expectedOn,
        priority,
        notes,
        supplierReference: "",
        submit,
        lines: form.lines.map((line) => ({ productId: line.productId, qty: line.qty })),
      }),
    onSuccess: (po) => {
      void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
      const keys = permissions.data?.keys ?? [];
      const mayApprove =
        po.status === "pending_approval" &&
        keys.includes("purchasing.approve") &&
        (permissions.data?.canSelfApprove ?? false);
      onDone({
        text: poCreatedText(po.poNumber, po.status),
        approve: mayApprove
          ? () =>
              router.replace({
                pathname: "/decide",
                params: { kind: "purchase_order.approve", id: po.id, branch: branch.id },
              })
          : null,
      });
    },
    onError: (failure) => setProblem(errorText(failure, "The order wasn't saved. Try again.")),
  });

  function send(submit: boolean) {
    if (blocked) {
      setProblem(blocked);
      return;
    }
    setProblem(null);
    create.mutate(submit);
  }

  const loadingLines = supplier !== null && (reorder.isPending || prices.isPending);
  const totalText =
    form.lines.length === 0
      ? null
      : `About ${formatMoney(total.total)} with tax${
          total.unpriced > 0 ? `, ${total.unpriced} without a price` : ""
        }`;

  return (
    <Frame
      title={NEW_TITLES.po}
      reference={branch.name}
      footer={
        <View style={styles.actions}>
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          {totalText ? <Text style={styles.total}>{totalText}</Text> : null}
          <Button
            label="Send for approval"
            busy={create.isPending && create.variables === true}
            disabled={create.isPending}
            onPress={() => send(true)}
          />
          <Button
            label="Save as draft"
            variant="outline"
            busy={create.isPending && create.variables === false}
            disabled={create.isPending}
            onPress={() => send(false)}
          />
        </View>
      }
    >
      <Field label="Supplier" hint={supplier ? leadText(supplier.leadTimeDays) : null}>
        {suppliers.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : suppliers.error ? (
          <Text style={styles.problem}>
            {errorText(suppliers.error, "Couldn't load suppliers.")}
          </Text>
        ) : ordered.length === 0 ? (
          <Text style={styles.muted}>There are no active suppliers yet.</Text>
        ) : (
          <ChipRow
            options={ordered.map((entry) => ({ value: entry.id, label: entry.name }))}
            value={supplier?.id ?? null}
            onChange={setSupplierId}
          />
        )}
      </Field>

      <Field label="What is it for?">
        <ChipRow options={PURPOSE_OPTIONS} value={purpose} onChange={setPurpose} wrap />
        {purpose === "other" ? (
          <FormInput
            value={purposeNote}
            onChange={setPurposeNote}
            placeholder="Say what it's for"
            maxLength={PO_PURPOSE_NOTE_MAX}
            label="What the order is for"
          />
        ) : null}
      </Field>

      <Field label="Products">
        {loadingLines ? (
          <ActivityIndicator color={colors.accent} />
        ) : reorder.error || prices.error ? (
          <Text style={styles.problem}>
            {errorText(reorder.error ?? prices.error, "Couldn't read what is low.")}
          </Text>
        ) : (
          <LineList
            form={form}
            emptyText={
              supplier
                ? `Nothing from ${supplier.name} is low here. Add products below.`
                : "Pick a supplier first."
            }
          />
        )}
        {supplier ? (
          <ProductSearch
            branchId={branch.id}
            onPick={(row) => form.add(lineFromSearch(row, Math.max(1, row.reorderGap)))}
            pickProblem={(row) =>
              priceMap?.has(row.productId)
                ? null
                : `${supplier.name} has no price for ${row.product.name}. Add one on the desktop first.`
            }
          />
        ) : null}
      </Field>

      <Field label="Expected on">
        <ChipRow
          options={dateOptions(dates.choices)}
          value={expectedOn}
          onChange={setExpectedPick}
        />
      </Field>

      <Field label="Priority">
        <ChipRow options={PRIORITIES} value={priority} onChange={setPriority} />
      </Field>

      <Field label="Notes (optional)">
        <FormInput
          value={notes}
          onChange={setNotes}
          placeholder="Anything the supplier or the team should know"
          maxLength={2000}
          multiline
          label="Notes"
        />
      </Field>
    </Frame>
  );
}

function leadText(days: number): string {
  return days > 0 ? `Usually delivers in ${days} ${days === 1 ? "day" : "days"}` : "";
}

function dateOptions(choices: readonly { date: string; label: string }[]) {
  return choices.map((choice) => ({ value: choice.date, label: choice.label }));
}

function usableQty(
  batches: readonly { availableQty: number; expired: boolean; isQuarantined: boolean }[],
): number {
  return batches
    .filter((batch) => !batch.expired && !batch.isQuarantined)
    .reduce((sum, batch) => sum + Math.max(0, batch.availableQty), 0);
}

function SendForm({
  branch,
  prefill,
  onDone,
}: {
  branch: TenantBranch;
  prefill: Prefill;
  onDone: (done: Done) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { branches } = useScope();
  const permissions = useQuery(myPermissionsQuery(api, branch.id));
  // Phase 3b: "Send" on another branch's request answers it, for the product and amount asked.
  const asked = useQuery({
    ...askedOfBranchQuery(api, branch.id),
    enabled: prefill.request !== null,
  });
  const request = prefill.request
    ? (asked.data?.find((entry) => entry.id === prefill.request && entry.status === "open") ?? null)
    : null;
  const fixedTo = request ? request.toBranch : prefill.to;
  const others = branches.filter((entry) => entry.id !== branch.id);
  // A branch outside this person's own list can still be sent to when a suggestion names it.
  const choices: { id: string; name: string }[] =
    fixedTo && !others.some((entry) => entry.id === fixedTo.id) ? [fixedTo, ...others] : others;
  const [toId, setToId] = useState<string | null>(prefill.to?.id ?? null);
  const to =
    (request ? request.toBranch : null) ??
    choices.find((entry) => entry.id === toId) ??
    choices[0] ??
    null;
  const seeded = request !== null || prefill.product !== null;
  const short = useQuery({
    ...shortStockQuery(api, to?.id ?? ""),
    enabled: to !== null && !seeded,
  });
  const candidates: FormLine[] | undefined = request
    ? [requestLine(request)]
    : prefill.product
      ? [expiringLine(prefill.product.id, prefill.product.name, prefill.product.qty)]
      : to && short.data
        ? sendCandidates(short.data, branch.id, branch.name, to.name)
        : short.error
          ? []
          : undefined;
  const form = useFormLines(
    request
      ? `request:${request.id}`
      : prefill.product
        ? `expiring:${to?.id ?? ""}`
        : (to?.id ?? ""),
    candidates,
  );
  const [reason, setReason] = useState<TransferReason>(
    prefill.product ? "expiring_here" : "low_there",
  );
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      const items: { productId: string; batchId: string; qty: number }[] = [];
      for (const line of form.lines) {
        const stock = await productBatches(api, branch.id, line.productId);
        const picked = pickBatchesFefo(stock.batches, line.qty);
        if (!picked) throw new Error(shortBatchText(line.name, usableQty(stock.batches)));
        items.push(...picked.map((pick) => ({ productId: line.productId, ...pick })));
      }
      return createTransfer(api, branch.id, {
        toBranchId: to!.id,
        notes: transferNotes(reason, note),
        items,
        stockRequestId: request?.id ?? null,
      });
    },
    onSuccess: (transfer) => {
      void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
      if (request) void queryClient.invalidateQueries({ queryKey: ["stock-requests"] });
      const keys = permissions.data?.keys ?? [];
      const mayApprove =
        transfer.status === "requested" &&
        keys.includes("transfers.approve") &&
        (permissions.data?.canSelfApprove ?? false);
      onDone({
        text:
          transfer.status === "requested"
            ? `${transfer.transferNumber} to ${to!.name} is waiting for approval.`
            : `${transfer.transferNumber} to ${to!.name} is saved.`,
        approve: mayApprove
          ? () =>
              router.replace({
                pathname: "/decide",
                params: { kind: "transfer.approve", id: transfer.id, branch: branch.id },
              })
          : null,
      });
    },
    onError: (failure) => setProblem(errorText(failure, "The transfer wasn't saved. Try again.")),
  });

  if (prefill.request && asked.isPending) {
    return (
      <Frame title={NEW_TITLES.send} reference={branch.name}>
        <ActivityIndicator color={colors.accent} />
      </Frame>
    );
  }
  if (prefill.request && !request) {
    return (
      <Frame title={NEW_TITLES.send} reference={branch.name}>
        {asked.error ? (
          <LoadProblem
            message={errorText(asked.error, "Couldn't load the request.")}
            onRetry={() => void asked.refetch()}
          />
        ) : (
          <Text style={styles.muted}>
            {"This request has already been answered or withdrawn. Nothing to send."}
          </Text>
        )}
      </Frame>
    );
  }
  if (!to) {
    return (
      <Frame title={NEW_TITLES.send} reference={branch.name}>
        <Text style={styles.muted}>{"There's no other branch to send stock to."}</Text>
      </Frame>
    );
  }

  return (
    <Frame
      title={NEW_TITLES.send}
      reference={branch.name}
      footer={
        <View style={styles.actions}>
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          <Button
            label={`Send to ${to.name}`}
            busy={create.isPending}
            onPress={() => {
              if (form.lines.length === 0) {
                setProblem("Add at least one product.");
                return;
              }
              setProblem(null);
              create.mutate();
            }}
          />
          <Text style={styles.muted}>
            The batches that expire soonest go first. It waits for approval before it leaves.
          </Text>
        </View>
      }
    >
      <Field label="Send to" hint={request ? `Answers ${request.toBranch.name}'s request` : null}>
        {request ? (
          <Text style={styles.muted}>{request.toBranch.name}</Text>
        ) : (
          <ChipRow
            options={choices.map((entry) => ({ value: entry.id, label: entry.name }))}
            value={to.id}
            onChange={setToId}
          />
        )}
      </Field>
      <Field label="Why">
        <ChipRow options={TRANSFER_REASONS} value={reason} onChange={setReason} wrap />
      </Field>
      <Field label="Products">
        {!seeded && short.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : !seeded && short.error ? (
          <Text style={styles.problem}>
            {`Couldn't read what ${to.name} is short of. Add products below.`}
          </Text>
        ) : (
          <LineList
            form={form}
            emptyText={`${to.name} isn't short of anything ${branch.name} can spare. Add products below.`}
          />
        )}
        <ProductSearch
          branchId={branch.id}
          onPick={(row) => form.add(lineFromSearch(row))}
          pickProblem={(row) =>
            row.availableQty > 0 ? null : `${branch.name} has no ${row.product.name} to send.`
          }
        />
      </Field>
      <Field label="Note (optional)">
        <FormInput
          value={note}
          onChange={setNote}
          placeholder={`For ${to.name}`}
          maxLength={500}
          multiline
          label="Note"
        />
      </Field>
    </Frame>
  );
}

const NO_DATE = "";

function AskForm({ branch, onDone }: { branch: TenantBranch; onDone: (done: Done) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { branches } = useScope();
  const others = branches.filter((entry) => entry.id !== branch.id);
  const [fromId, setFromId] = useState<string | null>(null);
  const from = others.find((entry) => entry.id === fromId) ?? others[0] ?? null;
  const short = useQuery(shortStockQuery(api, branch.id));
  const candidates: FormLine[] | undefined =
    from && short.data ? askCandidates(short.data, from.id) : short.error ? [] : undefined;
  const form = useFormLines(from?.id ?? "", candidates);
  const [choicesAt] = useState(() => Date.now());
  const dueChoices = [
    { value: NO_DATE, label: "No date" },
    ...dateOptions(dueDateChoices(choicesAt, branch.timezone)),
  ];
  const [neededBy, setNeededBy] = useState<string>(NO_DATE);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const ask = useMutation({
    mutationFn: () =>
      askBranchForLines(api, branch.id, {
        fromBranchId: from!.id,
        neededBy: neededBy || null,
        note,
        lines: form.lines.map((line) => ({
          productId: line.productId,
          name: line.name,
          qty: line.qty,
        })),
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
      void queryClient.invalidateQueries({ queryKey: stockRequestKeys.open(branch.id) });
      const text = askResultText(from!.name, result.sent.length, result.failed);
      if (result.sent.length === 0) {
        setProblem(text);
        return;
      }
      onDone({ text, approve: null });
    },
    onError: (failure) => setProblem(errorText(failure, "The request didn't go through.")),
  });

  if (!from) {
    return (
      <Frame title={NEW_TITLES.ask} reference={branch.name}>
        <Text style={styles.muted}>{"There's no other branch to ask."}</Text>
      </Frame>
    );
  }

  return (
    <Frame
      title={NEW_TITLES.ask}
      reference={branch.name}
      footer={
        <View style={styles.actions}>
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          <Button
            label={`Ask ${from.name}`}
            busy={ask.isPending}
            onPress={() => {
              if (form.lines.length === 0) {
                setProblem("Add at least one product.");
                return;
              }
              setProblem(null);
              ask.mutate();
            }}
          />
          <Text style={styles.muted}>
            {`${from.name} picks the batches and sends a transfer, or says why not.`}
          </Text>
        </View>
      }
    >
      <Field label="Ask which branch">
        <ChipRow
          options={others.map((entry) => ({ value: entry.id, label: entry.name }))}
          value={from.id}
          onChange={setFromId}
        />
      </Field>
      <Field label="Products">
        {short.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : short.error ? (
          <Text style={styles.problem}>
            {"Couldn't read what is low here. Add products below."}
          </Text>
        ) : (
          <LineList
            form={form}
            emptyText={`Nothing low here that ${from.name} has. Add products below.`}
          />
        )}
        <ProductSearch
          branchId={branch.id}
          onPick={(row) => {
            const there =
              row.otherBranches.find((entry) => entry.branchId === from.id)?.available ?? 0;
            form.add(lineFromSearch(row, Math.min(Math.max(1, row.reorderGap), there)));
          }}
          pickProblem={(row) =>
            (row.otherBranches.find((entry) => entry.branchId === from.id)?.available ?? 0) > 0
              ? null
              : `${from.name} has no ${row.product.name} to send.`
          }
        />
      </Field>
      <Field label="Needed by">
        <ChipRow options={dueChoices} value={neededBy} onChange={setNeededBy} />
      </Field>
      <Field label="Note (optional)">
        <FormInput
          value={note}
          onChange={setNote}
          placeholder="Note for them"
          maxLength={STOCK_REQUEST_TEXT_MAX}
          multiline
          label="Note for them"
        />
      </Field>
    </Frame>
  );
}

/** A custom stocktake takes 500 batches at most. */
const STOCKTAKE_BATCH_MAX = 500;
const STOCKTAKE_COUNTER_MAX = 20;

function StocktakeForm({ branch, onDone }: { branch: TenantBranch; onDone: (done: Done) => void }) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<StocktakeChoice | null>(null);
  const [area, setArea] = useState("");
  const [noProducts] = useState<FormLine[]>([]);
  const products = useFormLines("stocktake", noProducts);
  const [choicesAt] = useState(() => Date.now());
  const dueChoices = [
    { value: NO_DATE, label: "No date" },
    ...dateOptions(dueDateChoices(choicesAt, branch.timezone)),
  ];
  const [due, setDue] = useState<string>(NO_DATE);
  const [counters, setCounters] = useState<ReadonlySet<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      const picked = STOCKTAKE_CHOICES.find((entry) => entry.value === choice)!;
      let batchIds: string[] | undefined;
      if (choice === "products") {
        batchIds = [];
        for (const line of products.lines) {
          const stock = await productBatches(api, branch.id, line.productId);
          batchIds.push(...stock.batches.map((batch) => batch.id));
        }
        if (batchIds.length === 0) throw new Error("These products have no batches here to count.");
        batchIds = batchIds.slice(0, STOCKTAKE_BATCH_MAX);
      }
      return createStocktake(api, branch.id, {
        title: stocktakeTitle(choice!, area),
        scope: picked.scope,
        areaLabel: choice === "area" ? area.trim() : null,
        expectedCompletionAt: due || null,
        counterIds: [...counters],
        batchIds,
        notes,
      });
    },
    onSuccess: (stocktake) => {
      void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
      const name = stocktake.stocktakeNumber ?? "The stocktake";
      onDone({
        text: `${name} is set up. The counting is done on the desktop.`,
        approve: null,
      });
    },
    onError: (failure) => setProblem(errorText(failure, "The stocktake wasn't set up. Try again.")),
  });

  return (
    <Frame
      title={NEW_TITLES.stocktake}
      reference={branch.name}
      footer={
        <View style={styles.actions}>
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          <Button
            label="Set up stocktake"
            busy={create.isPending}
            onPress={() => {
              const why = stocktakeProblem(choice, area, products.lines.length);
              if (why) {
                setProblem(why);
                return;
              }
              setProblem(null);
              create.mutate();
            }}
          />
        </View>
      }
    >
      <Field label="What to count">
        <ChipRow
          options={STOCKTAKE_CHOICES.map((entry) => ({ value: entry.value, label: entry.label }))}
          value={choice}
          onChange={setChoice}
          wrap
        />
      </Field>
      {choice === "area" ? (
        <Field label="Shelf area">
          <FormInput
            value={area}
            onChange={setArea}
            placeholder="Shelf B"
            maxLength={160}
            label="Shelf area"
          />
        </Field>
      ) : null}
      {choice === "products" ? (
        <Field label="Products">
          <LineList form={products} showQty={false} emptyText="Add the products to count." />
          <ProductSearch branchId={branch.id} onPick={(row) => products.add(lineFromSearch(row))} />
        </Field>
      ) : null}
      <Field label="Due">
        <ChipRow options={dueChoices} value={due} onChange={setDue} />
      </Field>
      <Field label="Who counts (optional)">
        <CounterPicker
          branchId={branch.id}
          picked={counters}
          onToggle={(id) =>
            setCounters((now) => {
              const next = new Set(now);
              if (next.has(id)) next.delete(id);
              else if (next.size < STOCKTAKE_COUNTER_MAX) next.add(id);
              return next;
            })
          }
        />
      </Field>
      <Field label="Notes (optional)">
        <FormInput
          value={notes}
          onChange={setNotes}
          placeholder="Anything the counters should know"
          maxLength={2000}
          multiline
          label="Notes"
        />
      </Field>
    </Frame>
  );
}

/** The people who may count, best first (on shift, fewer open tasks); tick one or more. */
function CounterPicker({
  branchId,
  picked,
  onToggle,
}: {
  branchId: string;
  picked: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const people = useQuery(peopleForKindQuery(api, branchId, "stocktake.count"));
  const [everyone, setEveryone] = useState(false);
  if (people.isPending) return <ActivityIndicator color={colors.accent} />;
  if (people.error) {
    return <Text style={styles.problem}>{errorText(people.error, "Couldn't load people.")}</Text>;
  }
  const shown = pickerRows(people.data ?? [], { everyone });
  return (
    <View style={styles.people}>
      {shown.rows.map((person: DailyWorkAssigneeCandidate) => {
        const on = picked.has(person.id);
        return (
          <Pressable
            key={person.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: !person.eligible }}
            disabled={!person.eligible}
            onPress={() => onToggle(person.id)}
            style={[styles.person, !person.eligible && styles.dim]}
          >
            <Feather
              name={on ? "check-square" : "square"}
              size={20}
              color={on ? colors.accent : colors.textMuted}
            />
            <View style={styles.personText}>
              <Text style={styles.personName}>{pickerName(person)}</Text>
              <Text style={styles.muted}>{pickerLine(person)}</Text>
            </View>
          </Pressable>
        );
      })}
      {!everyone && shown.more > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setEveryone(true)} style={styles.more}>
          <Text style={styles.link}>{`Show everyone (${shown.more} more)`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const ME = "";

/**
 * Phase 4: a to-do, such as "Call Hemas about the short delivery", for the person adding it or
 * (owners and managers) someone at the branch, with an optional due time. Managers can also set
 * it to repeat every week or month, as a routine ("Check the fridge log every Monday").
 */
function TodoForm({ branch, onDone }: { branch: TenantBranch; onDone: (done: Done) => void }) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const { me } = useScope();
  const permissions = useQuery(myPermissionsQuery(api, branch.id));
  const manager = managesBranch(permissions.data?.keys ?? [], me?.branchRoles, branch.id);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState<string>(ME);
  const [choicesAt] = useState(() => Date.now());
  const dueChoices = [
    { value: NO_DATE, label: "No date" },
    ...workDueChoices(choicesAt, branch.timezone).map((choice) => ({
      value: choice.at,
      label: choice.label,
    })),
  ];
  const [due, setDue] = useState<string>(NO_DATE);
  const [repeat, setRepeat] = useState<RepeatChoice>("once");
  const [weekdays, setWeekdays] = useState<ReadonlySet<number>>(new Set());
  const [monthDay, setMonthDay] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const repeating = manager && repeat !== "once";

  const create = useMutation({
    mutationFn: async () => {
      const assigneeId = manager && assignee !== ME ? assignee : undefined;
      if (repeating) {
        const created = await createRoutine(api, branch.id, {
          title,
          note,
          assigneeId,
          ...(repeat === "monthly"
            ? { monthDay: Number(monthDay) }
            : { weekdays: [...weekdays].sort((a, b) => a - b) }),
        });
        return created.firstRun;
      }
      await createTodo(api, branch.id, { title, note, assigneeId, dueAt: due || undefined });
      return null;
    },
    onSuccess: (firstRun) => {
      void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
      onDone({ text: todoAddedText(firstRun, dayKey(Date.now(), branch.timezone)), approve: null });
    },
    onError: (failure) => setProblem(errorText(failure, "The to-do wasn't added. Try again.")),
  });

  return (
    <Frame
      title={NEW_TITLES.todo}
      reference={branch.name}
      footer={
        <View style={styles.actions}>
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          <Button
            label="Add to-do"
            busy={create.isPending}
            onPress={() => {
              const why = todoProblem(title, repeating ? repeat : "once", [...weekdays], monthDay);
              if (why) {
                setProblem(why);
                return;
              }
              setProblem(null);
              create.mutate();
            }}
          />
        </View>
      }
    >
      <Field label="What needs doing">
        <FormInput
          value={title}
          onChange={setTitle}
          placeholder="Call Hemas about the short delivery"
          maxLength={WORK_TODO_TITLE_MAX}
          label="What needs doing"
        />
      </Field>
      {manager ? (
        <Field label="For">
          <TodoPersonPicker branchId={branch.id} picked={assignee} onPick={setAssignee} />
        </Field>
      ) : null}
      {repeating ? null : (
        <Field label="Due">
          <ChipRow options={dueChoices} value={due} onChange={setDue} />
        </Field>
      )}
      {manager ? (
        <Field label="Repeat" hint={repeating ? "Each one is due by the end of its day." : null}>
          <ChipRow options={REPEAT_OPTIONS} value={repeat} onChange={setRepeat} wrap />
          {repeat === "weekly" ? (
            <View style={styles.weekdays}>
              {WORK_WEEKDAY_SHORT.map((label, index) => {
                const day = index + 1;
                const on = weekdays.has(day);
                return (
                  <Pressable
                    key={label}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={label}
                    onPress={() =>
                      setWeekdays((now) => {
                        const next = new Set(now);
                        if (next.has(day)) next.delete(day);
                        else next.add(day);
                        return next;
                      })
                    }
                    style={[styles.weekday, on && styles.weekdayOn]}
                  >
                    <Text style={[styles.weekdayText, on && styles.weekdayTextOn]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {repeat === "monthly" ? (
            <ChipRow options={MONTH_DAY_OPTIONS} value={monthDay} onChange={setMonthDay} />
          ) : null}
        </Field>
      ) : null}
      <Field label="Note (optional)">
        <FormInput
          value={note}
          onChange={setNote}
          placeholder="Anything that helps"
          maxLength={WORK_TODO_NOTE_MAX}
          multiline
          label="Note"
        />
      </Field>
    </Frame>
  );
}

/** "Me" first, then the people at the branch who may take a to-do, best first. */
function TodoPersonPicker({
  branchId,
  picked,
  onPick,
}: {
  branchId: string;
  picked: string;
  onPick: (id: string) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const people = useQuery(peopleForKindQuery(api, branchId, "todo.do"));
  const [everyone, setEveryone] = useState(false);
  const others = (people.data ?? []).filter((person) => !person.self);
  const shown = pickerRows(others, { everyone });
  const row = (id: string, name: string, line: string | null, eligible: boolean) => {
    const on = picked === id;
    return (
      <Pressable
        key={id || "me"}
        accessibilityRole="radio"
        accessibilityState={{ checked: on, disabled: !eligible }}
        disabled={!eligible}
        onPress={() => onPick(id)}
        style={[styles.person, !eligible && styles.dim]}
      >
        <Feather
          name={on ? "check-circle" : "circle"}
          size={20}
          color={on ? colors.accent : colors.textMuted}
        />
        <View style={styles.personText}>
          <Text style={styles.personName}>{name}</Text>
          {line ? <Text style={styles.muted}>{line}</Text> : null}
        </View>
      </Pressable>
    );
  };
  return (
    <View style={styles.people}>
      {row(ME, "Me", null, true)}
      {people.isPending ? <ActivityIndicator color={colors.accent} /> : null}
      {people.error ? (
        <Text style={styles.problem}>{errorText(people.error, "Couldn't load people.")}</Text>
      ) : null}
      {shown.rows.map((person: DailyWorkAssigneeCandidate) =>
        row(person.id, pickerName(person), pickerLine(person), person.eligible),
      )}
      {!everyone && shown.more > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setEveryone(true)} style={styles.more}>
          <Text style={styles.link}>{`Show everyone (${shown.more} more)`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function DoneNote({ done }: { done: Done }) {
  const styles = useStyles();
  const { palette } = useTheme();
  return (
    <View style={styles.doneBlock}>
      <View style={styles.banner} accessibilityLiveRegion="polite">
        <Feather name="check-circle" size={20} color={palette.success} />
        <Text style={[styles.bannerText, { color: palette.success }]}>{done.text}</Text>
      </View>
      {done.approve ? <Button label="Approve it now" onPress={done.approve} /> : null}
      <Button
        label="Back to Work"
        variant={done.approve ? "outline" : "primary"}
        onPress={() => router.replace("/daily-work")}
      />
    </View>
  );
}

function Frame({
  title,
  reference = null,
  footer = null,
  children,
}: {
  title: string;
  reference?: string | null;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={goBack}
          style={styles.back}
        >
          <Feather name="arrow-left" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle} accessibilityRole="header" numberOfLines={1}>
            {title}
          </Text>
          {reference ? (
            <Text style={styles.reference} numberOfLines={1}>
              {reference}
            </Text>
          ) : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingBottom: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  headerTitles: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 8 },
  headerTitle: { flexShrink: 1, fontSize: 20, fontWeight: "700", color: colors.text },
  reference: { flexShrink: 1, fontSize: 14, color: colors.textMuted },
  content: { padding: 16, gap: 20, paddingBottom: 32 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  actions: { gap: 8 },
  total: { fontSize: 15, fontWeight: "600", color: colors.text, textAlign: "center" },
  problem: { fontSize: 14, lineHeight: 20, color: tones.dangerInk },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  link: { fontSize: 15, fontWeight: "600", color: colors.accent },
  people: { gap: 4 },
  person: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 },
  personText: { flex: 1, gap: 2 },
  personName: { fontSize: 15, fontWeight: "600", color: colors.text },
  dim: { opacity: 0.5 },
  more: { minHeight: 44, justifyContent: "center" },
  weekdays: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  weekday: {
    minWidth: 52,
    minHeight: 44,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  weekdayOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  weekdayText: { fontSize: 15, fontWeight: "600", color: colors.text },
  weekdayTextOn: { color: colors.accentInk },
  doneBlock: { gap: 12 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: palette.successSoft,
    borderColor: palette.successLine,
  },
  bannerText: { flex: 1, fontSize: 15, fontWeight: "600", lineHeight: 21 },
}));
