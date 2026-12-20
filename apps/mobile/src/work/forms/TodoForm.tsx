import { Feather } from "@expo/vector-icons";
import {
  type DailyWorkAssigneeCandidate,
  dayKey,
  WORK_TODO_NOTE_MAX,
  WORK_TODO_TITLE_MAX,
  WORK_WEEKDAY_SHORT,
  workDueChoices,
} from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { api, myPermissionsQuery, type TenantBranch } from "../../api";
import { peopleForKindQuery } from "../../api/work-create";
import { createRoutine, createTodo } from "../../api/work-todos";
import { useScope } from "../../scope";
import { useTheme } from "../../theme";
import { Button } from "../../ui/Button";
import {
  managesBranch,
  MONTH_DAY_OPTIONS,
  NEW_TITLES,
  REPEAT_OPTIONS,
  type RepeatChoice,
  todoAddedText,
  todoProblem,
} from "../new-work";
import { ChipRow, Field, FormInput } from "../NewWorkParts";
import { pickerLine, pickerName, pickerRows } from "../presentation";
import { type Done, errorText, Frame, NO_DATE, useFormStyles } from "./common";

const ME = "";

/**
 * Phase 4: a to-do, such as "Call Hemas about the short delivery", for the person adding it or
 * (owners and managers) someone at the branch, with an optional due time. Managers can also set
 * it to repeat every week or month, as a routine ("Check the fridge log every Monday").
 */
export function TodoForm({
  branch,
  onDone,
}: {
  branch: TenantBranch;
  onDone: (done: Done) => void;
}) {
  const styles = useFormStyles();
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
  const styles = useFormStyles();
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
