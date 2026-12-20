import { dueDateChoices, STOCK_REQUEST_TEXT_MAX } from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { api, type TenantBranch } from "../../api";
import { stockRequestKeys } from "../../api/stock-requests";
import { askBranchForLines, shortStockQuery } from "../../api/work-create";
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
