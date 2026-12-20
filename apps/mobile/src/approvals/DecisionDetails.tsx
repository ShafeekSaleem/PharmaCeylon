import { Feather } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { localDateWords } from "../i18n/dates";
import { t } from "../i18n/words";
import { makeStyles, useTheme } from "../theme";
import { useCardStyle, WebLink } from "../ui/bits";
import { clockText } from "../ui/format";
import { decideWords as words } from "./decide.words";
import { KIND_WORDS, type LoadedDecision } from "./decisions";
import { waitingText } from "./presentation";

/**
 * The body of the decision screen (`app/(tabs)/decide.tsx`): the amount or subject, who raised it,
 * the reason, every item, the facts, and the notes on who may decide and what happens if it
 * changes.
 */

/** Items shown before "Show all", so the decision buttons stay near the top. */
const FIRST_LINES = 8;

/** Every item of the document (Dec 14 review): a long order opens fully on the phone. */
function ItemLines({ lines }: { lines: string[] }) {
  const styles = useStyles();
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, FIRST_LINES);
  return (
    <Section title={t(words.items, { count: lines.length })}>
      {shown.map((line, index) => (
        <Text key={`${index}-${line}`} style={styles.line}>
          {line}
        </Text>
      ))}
      {lines.length > FIRST_LINES ? (
        <Pressable
          accessibilityRole="button"
          style={styles.moreLines}
          onPress={() => setAll((open) => !open)}
        >
          <Text style={styles.moreLinesText}>
            {all ? t(words.showFewer) : t(words.showAllItems, { count: lines.length })}
          </Text>
        </Pressable>
      ) : null}
    </Section>
  );
}

/** "14:30" today, else "11 Dec, 14:30", with the month in the phone's language. */
function whenText(at: string, now: number): string {
  return localDateWords(clockText(new Date(at).getTime(), now));
}

export function DecisionDetails({
  data,
  who,
  now,
  title,
  ownBlocked,
  decided,
}: {
  data: LoadedDecision;
  who: string | null;
  now: number;
  title: string;
  ownBlocked: boolean;
  decided: boolean;
}) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors } = useTheme();
  const kindWords = KIND_WORDS[data.kind];
  const raisedBy = data.raisedBy.name ?? who;
  const waited = data.raisedAt ? waitingText(data.raisedAt, now) : null;

  return (
    <>
      <View style={[cardStyle, styles.card]}>
        <View style={styles.pillRow}>
          <View style={styles.kindPill}>
            <Feather name={kindWords.icon} size={14} color={colors.accent} />
            <Text style={styles.kindPillText}>{kindWords.label}</Text>
          </View>
          {waited && !decided ? (
            <Text style={[styles.muted, waited.long && styles.longWait]}>{waited.text}</Text>
          ) : null}
        </View>
        {data.amount ? (
          <>
            <Text style={styles.amountLabel}>{data.amount.label}</Text>
            <Text
              style={styles.amount}
              accessibilityLabel={`${data.amount.label} ${data.amount.value}`}
            >
              {data.amount.value}
            </Text>
          </>
        ) : (
          <Text style={styles.subject}>{data.subject}</Text>
        )}
        {raisedBy ? (
          <Text style={styles.muted}>
            {t(words.raisedBy, { name: raisedBy })}
            {data.raisedAt ? ` · ${whenText(data.raisedAt, now)}` : ""}
          </Text>
        ) : null}
      </View>

      {data.reason ? (
        <Section title={t(words.reasonTitle)}>
          <Text style={styles.body}>{data.reason}</Text>
        </Section>
      ) : null}

      {data.lines.length ? <ItemLines lines={data.lines} /> : null}

      {data.facts.length || !decided ? (
        <Section title={t(words.detailsTitle)}>
          {data.facts.map((fact) => (
            <View key={fact.label} style={styles.fact}>
              <Text style={styles.factLabel}>{fact.label}</Text>
              <Text style={styles.factValue}>{fact.value}</Text>
            </View>
          ))}
          {!decided ? <Text style={styles.next}>{data.next}</Text> : null}
        </Section>
      ) : null}

      {!decided ? (
        <View style={styles.notes}>
          {ownBlocked ? (
            <Note
              icon="user-x"
              text={data.kind === "stocktake.approve" ? t(words.youCounted) : t(words.youRaised)}
            />
          ) : data.waitsOnWeb ? (
            <Note icon="monitor" text={data.waitsOnWeb} />
          ) : raisedBy ? (
            <Note icon="users" text={t(words.someoneElseRaised)} />
          ) : null}
          {data.changedAt ? (
            <Note
              icon="clock"
              text={t(words.lastChanged, { when: whenText(data.changedAt, now) })}
            />
          ) : (
            <Note icon="clock" text={t(words.mayChange)} />
          )}
        </View>
      ) : null}

      <View style={styles.webLink}>
        <WebLink path={data.href} label={t(words.openOnWeb, { title })} />
      </View>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Note({
  icon,
  text,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  text: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.note}>
      <Feather name={icon} size={16} color={colors.textMuted} />
      <Text style={styles.noteText}>{text}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  card: { gap: 6, marginTop: 0 },
  pillRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  kindPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: palette.accentSoft,
  },
  kindPillText: { fontSize: 13, fontWeight: "600", color: colors.accent },
  amountLabel: { fontSize: 13, color: colors.textMuted, marginTop: 6 },
  amount: { fontSize: 30, fontWeight: "700", color: colors.text },
  subject: { fontSize: 18, fontWeight: "600", color: colors.text, marginTop: 6 },
  muted: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  longWait: { color: tones.warnInk, fontWeight: "500" },
  body: { fontSize: 15, color: colors.text, lineHeight: 22 },
  section: { gap: 6 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  line: { fontSize: 15, color: colors.text, lineHeight: 22 },
  moreLines: { minHeight: 44, justifyContent: "center", marginTop: 4 },
  moreLinesText: { fontSize: 15, fontWeight: "600", color: colors.accent },
  fact: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  factLabel: { fontSize: 14, color: colors.textMuted },
  factValue: { flex: 1, fontSize: 14, color: colors.text, textAlign: "right" },
  next: { fontSize: 14, color: colors.text, lineHeight: 20, marginTop: 4 },
  notes: { gap: 8 },
  note: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  noteText: { flex: 1, fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  webLink: { alignItems: "center", paddingVertical: 8 },
}));
