import {
  expectedOnChoices,
  orderSupplierPicks,
  PO_PURPOSE_NOTE_MAX,
  PO_PURPOSES,
  type PoPurpose,
  poDraftTotal,
  poPurposeProblem,
} from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { api, myPermissionsQuery, type TenantBranch } from "../../api";
import {
  createPurchaseOrder,
  reorderForSupplierQuery,
  supplierPicksQuery,
  supplierPricesQuery,
} from "../../api/work-create";
import { t } from "../../i18n";
import { useTheme } from "../../theme";
import { Button } from "../../ui/Button";
import { formatMoney } from "../../ui/format";
import {
  lineFromSearch,
  NEW_TITLES,
  poCandidates,
  poCreatedText,
  poPurposeLabel,
} from "../new-work";
import { ChipRow, Field, FormInput, LineList, ProductSearch, useFormLines } from "../NewWorkParts";
import { workWords as words } from "../work.words";
import {
  dateOptions,
  type Done,
  errorText,
  Frame,
  type Prefill,
  useFormStyles,
} from "./common";

const PRIORITIES = [
  {
    value: "normal",
    get label() {
      return t(words.priorityNormal);
    },
  },
  {
    value: "high",
    get label() {
      return t(words.priorityHigh);
    },
  },
  {
    value: "urgent",
    get label() {
      return t(words.priorityUrgent);
    },
  },
] as const;
type Priority = (typeof PRIORITIES)[number]["value"];

/** The purpose chips in the phone's words (the values and the web's words are shared). */
function purposeOptions() {
  return PO_PURPOSES.map((value) => ({ value, label: poPurposeLabel(value) }));
}

export function PurchaseOrderForm({
  branch,
  prefill,
  onDone,
}: {
  branch: TenantBranch;
  prefill: Prefill;
  onDone: (done: Done) => void;
}) {
  const styles = useFormStyles();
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
      ? t(words.pickSupplier)
      : form.lines.length === 0
        ? t(words.addAtLeastOne)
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
    onError: (failure) => setProblem(errorText(failure, t(words.orderNotSaved))),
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
      : total.unpriced > 0
        ? t(words.totalWithTaxUnpriced, {
            amount: formatMoney(total.total),
            count: total.unpriced,
          })
        : t(words.totalWithTax, { amount: formatMoney(total.total) });

  return (
    <Frame
      title={NEW_TITLES.po}
      reference={branch.name}
      footer={
        <View style={styles.actions}>
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          {totalText ? <Text style={styles.total}>{totalText}</Text> : null}
          <Button
            label={t(words.sendForApproval)}
            busy={create.isPending && create.variables === true}
            disabled={create.isPending}
            onPress={() => send(true)}
          />
          <Button
            label={t(words.saveDraft)}
            variant="outline"
            busy={create.isPending && create.variables === false}
            disabled={create.isPending}
            onPress={() => send(false)}
          />
        </View>
      }
    >
      <Field label={t(words.supplier)} hint={supplier ? leadText(supplier.leadTimeDays) : null}>
        {suppliers.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : suppliers.error ? (
          <Text style={styles.problem}>
            {errorText(suppliers.error, t(words.suppliersFailed))}
          </Text>
        ) : ordered.length === 0 ? (
          <Text style={styles.muted}>{t(words.noSuppliers)}</Text>
        ) : (
          <ChipRow
            options={ordered.map((entry) => ({ value: entry.id, label: entry.name }))}
            value={supplier?.id ?? null}
            onChange={setSupplierId}
          />
        )}
      </Field>

      <Field label={t(words.whatFor)}>
        <ChipRow options={purposeOptions()} value={purpose} onChange={setPurpose} wrap />
        {purpose === "other" ? (
          <FormInput
            value={purposeNote}
            onChange={setPurposeNote}
            placeholder={t(words.sayWhatFor)}
            maxLength={PO_PURPOSE_NOTE_MAX}
            label={t(words.whatOrderFor)}
          />
        ) : null}
      </Field>

      <Field label={t(words.products)}>
        {loadingLines ? (
          <ActivityIndicator color={colors.accent} />
        ) : reorder.error || prices.error ? (
          <Text style={styles.problem}>
            {errorText(reorder.error ?? prices.error, t(words.lowFailed))}
          </Text>
        ) : (
          <LineList
            form={form}
            emptyText={
              supplier
                ? t(words.nothingLowFrom, { supplier: supplier.name })
                : t(words.pickSupplierFirst)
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
                : t(words.noPrice, { supplier: supplier.name, product: row.product.name })
            }
          />
        ) : null}
      </Field>

      <Field label={t(words.expectedOn)}>
        <ChipRow
          options={dateOptions(dates.choices)}
          value={expectedOn}
          onChange={setExpectedPick}
        />
      </Field>

      <Field label={t(words.priority)}>
        <ChipRow options={PRIORITIES} value={priority} onChange={setPriority} />
      </Field>

      <Field label={t(words.notesOptional)}>
        <FormInput
          value={notes}
          onChange={setNotes}
          placeholder={t(words.poNotesPlaceholder)}
          maxLength={2000}
          multiline
          label={t(words.notesLabel)}
        />
      </Field>
    </Frame>
  );
}

function leadText(days: number): string {
  return days > 0 ? t(words.leadTime, { count: days }) : "";
}
