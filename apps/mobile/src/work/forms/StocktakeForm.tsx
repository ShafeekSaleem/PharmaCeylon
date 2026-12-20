import { Feather } from "@expo/vector-icons";
import {
  type DailyWorkAssigneeCandidate,
  dueDateChoices,
  STOCKTAKE_CHOICES,
  type StocktakeChoice,
  stocktakeProblem,
  stocktakeTitle,
} from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { api, type TenantBranch } from "../../api";
import { createStocktake, peopleForKindQuery, productBatches } from "../../api/work-create";
import { t } from "../../i18n";
import { useTheme } from "../../theme";
import { Button } from "../../ui/Button";
import { type FormLine, lineFromSearch, NEW_TITLES, stocktakeChoiceLabel } from "../new-work";
import { ChipRow, Field, FormInput, LineList, ProductSearch, useFormLines } from "../NewWorkParts";
import { pickerLine, pickerName, pickerRows } from "../presentation";
import { workWords as words } from "../work.words";
import { dateOptions, type Done, errorText, Frame, NO_DATE, useFormStyles } from "./common";

/** A custom stocktake takes 500 batches at most. */
const STOCKTAKE_BATCH_MAX = 500;
const STOCKTAKE_COUNTER_MAX = 20;

export function StocktakeForm({
  branch,
  onDone,
}: {
  branch: TenantBranch;
  onDone: (done: Done) => void;
}) {
  const styles = useFormStyles();
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<StocktakeChoice | null>(null);
  const [area, setArea] = useState("");
  const [noProducts] = useState<FormLine[]>([]);
  const products = useFormLines("stocktake", noProducts);
  const [choicesAt] = useState(() => Date.now());
  const dueChoices = [
    { value: NO_DATE, label: t(words.noDate) },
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
        if (batchIds.length === 0) throw new Error(t(words.noBatchesToCount));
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
      const name = stocktake.stocktakeNumber ?? t(words.theStocktake);
      onDone({
        text: t(words.stocktakeSetUp, { name }),
        approve: null,
      });
    },
    onError: (failure) => setProblem(errorText(failure, t(words.stocktakeFailed))),
  });

  return (
    <Frame
      title={NEW_TITLES.stocktake}
      reference={branch.name}
      footer={
        <View style={styles.actions}>
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          <Button
            label={t(words.setUpStocktake)}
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
      <Field label={t(words.whatToCount)}>
        <ChipRow
          options={STOCKTAKE_CHOICES.map((entry) => ({
            value: entry.value,
            label: stocktakeChoiceLabel(entry.value),
          }))}
          value={choice}
          onChange={setChoice}
          wrap
        />
      </Field>
      {choice === "area" ? (
        <Field label={t(words.shelfArea)}>
          <FormInput
            value={area}
            onChange={setArea}
            placeholder={t(words.shelfPlaceholder)}
            maxLength={160}
            label={t(words.shelfArea)}
          />
        </Field>
      ) : null}
      {choice === "products" ? (
        <Field label={t(words.products)}>
          <LineList
            form={products}
            showQty={false}
            emptyText={t(words.addProductsToCount)}
          />
          <ProductSearch branchId={branch.id} onPick={(row) => products.add(lineFromSearch(row))} />
        </Field>
      ) : null}
      <Field label={t(words.due)}>
        <ChipRow options={dueChoices} value={due} onChange={setDue} />
      </Field>
      <Field label={t(words.whoCounts)}>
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
      <Field label={t(words.notesOptional)}>
        <FormInput
          value={notes}
          onChange={setNotes}
          placeholder={t(words.countersPlaceholder)}
          maxLength={2000}
          multiline
          label={t(words.notesLabel)}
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
  const styles = useFormStyles();
  const { colors } = useTheme();
  const people = useQuery(peopleForKindQuery(api, branchId, "stocktake.count"));
  const [everyone, setEveryone] = useState(false);
  if (people.isPending) return <ActivityIndicator color={colors.accent} />;
  if (people.error) {
    return (
      <Text style={styles.problem}>{errorText(people.error, t(words.peopleFailed))}</Text>
    );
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
          <Text style={styles.link}>{t(words.showEveryoneMore, { count: shown.more })}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
