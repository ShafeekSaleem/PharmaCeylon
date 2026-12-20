import { dueDateChoices, STOCK_REQUEST_TEXT_MAX } from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { api, type TenantBranch } from "../../api";
import { stockRequestKeys } from "../../api/stock-requests";
import { askBranchForLines, shortStockQuery } from "../../api/work-create";
import { t } from "../../i18n";
import { useScope } from "../../scope";
import { useTheme } from "../../theme";
import { Button } from "../../ui/Button";
import {
  askCandidates,
  askResultText,
  type FormLine,
  lineFromSearch,
  NEW_TITLES,
} from "../new-work";
import { ChipRow, Field, FormInput, LineList, ProductSearch, useFormLines } from "../NewWorkParts";
import { workWords as words } from "../work.words";
import { dateOptions, type Done, errorText, Frame, NO_DATE, useFormStyles } from "./common";

export function AskForm({
  branch,
  onDone,
}: {
  branch: TenantBranch;
  onDone: (done: Done) => void;
}) {
  const styles = useFormStyles();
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
    { value: NO_DATE, label: t(words.noDate) },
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
    onError: (failure) => setProblem(errorText(failure, t(words.askFailed))),
  });

  if (!from) {
    return (
      <Frame title={NEW_TITLES.ask} reference={branch.name}>
        <Text style={styles.muted}>{t(words.noBranchToAsk)}</Text>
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
            label={t(words.askBranch, { branch: from.name })}
            busy={ask.isPending}
            onPress={() => {
              if (form.lines.length === 0) {
                setProblem(t(words.addAtLeastOne));
                return;
              }
              setProblem(null);
              ask.mutate();
            }}
          />
          <Text style={styles.muted}>
            {t(words.askFootnote, { branch: from.name })}
          </Text>
        </View>
      }
    >
      <Field label={t(words.askWhich)}>
        <ChipRow
          options={others.map((entry) => ({ value: entry.id, label: entry.name }))}
          value={from.id}
          onChange={setFromId}
        />
      </Field>
      <Field label={t(words.products)}>
        {short.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : short.error ? (
          <Text style={styles.problem}>
            {t(words.lowHereFailed)}
          </Text>
        ) : (
          <LineList
            form={form}
            emptyText={t(words.nothingLowThere, { branch: from.name })}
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
              : t(words.noneToSend, { branch: from.name, product: row.product.name })
          }
        />
      </Field>
      <Field label={t(words.neededBy)}>
        <ChipRow options={dueChoices} value={neededBy} onChange={setNeededBy} />
      </Field>
      <Field label={t(words.noteOptional)}>
        <FormInput
          value={note}
          onChange={setNote}
          placeholder={t(words.noteForThem)}
          maxLength={STOCK_REQUEST_TEXT_MAX}
          multiline
          label={t(words.noteForThem)}
        />
      </Field>
    </Frame>
  );
}
