import {
  pickBatchesFefo,
  TRANSFER_REASONS,
  type TransferReason,
  transferNotes,
} from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { api, myPermissionsQuery, type TenantBranch } from "../../api";
import { askedOfBranchQuery } from "../../api/stock-requests";
import { createTransfer, productBatches, shortStockQuery } from "../../api/work-create";
import { t } from "../../i18n";
import { useScope } from "../../scope";
import { useTheme } from "../../theme";
import { Button } from "../../ui/Button";
import { LoadProblem } from "../../ui/bits";
import {
  expiringLine,
  type FormLine,
  lineFromSearch,
  NEW_TITLES,
  requestLine,
  sendCandidates,
  shortBatchText,
  transferReasonLabel,
} from "../new-work";
import { ChipRow, Field, FormInput, LineList, ProductSearch, useFormLines } from "../NewWorkParts";
import { workWords as words } from "../work.words";
import { type Done, errorText, Frame, type Prefill, useFormStyles } from "./common";

function usableQty(
  batches: readonly { availableQty: number; expired: boolean; isQuarantined: boolean }[],
): number {
  return batches
    .filter((batch) => !batch.expired && !batch.isQuarantined)
    .reduce((sum, batch) => sum + Math.max(0, batch.availableQty), 0);
}

export function SendForm({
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
            ? t(words.transferWaiting, { number: transfer.transferNumber, branch: to!.name })
            : t(words.transferSaved, { number: transfer.transferNumber, branch: to!.name }),
        approve: mayApprove
          ? () =>
              router.replace({
                pathname: "/decide",
                params: { kind: "transfer.approve", id: transfer.id, branch: branch.id },
              })
          : null,
      });
    },
    onError: (failure) => setProblem(errorText(failure, t(words.transferNotSaved))),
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
            message={errorText(asked.error, t(words.requestFailed))}
            onRetry={() => void asked.refetch()}
          />
        ) : (
          <Text style={styles.muted}>
            {t(words.requestGone)}
          </Text>
        )}
      </Frame>
    );
  }
  if (!to) {
    return (
      <Frame title={NEW_TITLES.send} reference={branch.name}>
        <Text style={styles.muted}>{t(words.noBranchToSend)}</Text>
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
            label={t(words.sendTo, { branch: to.name })}
            busy={create.isPending}
            onPress={() => {
              if (form.lines.length === 0) {
                setProblem(t(words.addAtLeastOne));
                return;
              }
              setProblem(null);
              create.mutate();
            }}
          />
          <Text style={styles.muted}>{t(words.sendFootnote)}</Text>
        </View>
      }
    >
      <Field
        label={t(words.sendToField)}
        hint={request ? t(words.answersRequest, { branch: request.toBranch.name }) : null}
      >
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
      <Field label={t(words.why)}>
        <ChipRow
          options={TRANSFER_REASONS.map((entry) => ({
            value: entry.value,
            label: transferReasonLabel(entry.value),
          }))}
          value={reason}
          onChange={setReason}
          wrap
        />
      </Field>
      <Field label={t(words.products)}>
        {!seeded && short.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : !seeded && short.error ? (
          <Text style={styles.problem}>
            {t(words.shortFailed, { branch: to.name })}
          </Text>
        ) : (
          <LineList
            form={form}
            emptyText={t(words.nothingToSpare, { there: to.name, here: branch.name })}
          />
        )}
        <ProductSearch
          branchId={branch.id}
          onPick={(row) => form.add(lineFromSearch(row))}
          pickProblem={(row) =>
            row.availableQty > 0
              ? null
              : t(words.noneToSend, { branch: branch.name, product: row.product.name })
          }
        />
      </Field>
      <Field label={t(words.noteOptional)}>
        <FormInput
          value={note}
          onChange={setNote}
          placeholder={t(words.forBranch, { branch: to.name })}
          maxLength={500}
          multiline
          label={t(words.noteLabel)}
        />
      </Field>
    </Frame>
  );
}
