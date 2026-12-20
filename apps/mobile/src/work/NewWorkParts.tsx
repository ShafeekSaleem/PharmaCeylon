import { Feather } from "@expo/vector-icons";
import { fillLines, NEW_WORK_FILL_MAX } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { api } from "../api";
import { t } from "../i18n";
import type { StockListRow } from "../api/stock";
import { searchProducts } from "../api/work-create";
import { makeStyles, useTheme } from "../theme";
import { FilterChip } from "../ui/bits";
import {
  addLines,
  type FormLine,
  LINE_MAX_QTY,
  removedText,
  type RemovedLine,
  removeLine,
  restoreLine,
  setLineQty,
} from "./new-work";
import { workWords as words } from "./work.words";

/** How long "Removed Panadol · Undo" stays under the list. */
const UNDO_MS = 5_000;

/**
 * The lines a "+ New" form holds. They start as the five lowest from `candidates` once those load
 * (again when `seedKey` changes, such as another supplier). Removed products aren't filled back.
 */
export function useFormLines(seedKey: string, candidates: readonly FormLine[] | undefined) {
  const [lines, setLines] = useState<FormLine[]>([]);
  const [seededFor, setSeededFor] = useState<string | null>(null);
  const [removedIds, setRemovedIds] = useState<ReadonlySet<string>>(new Set());
  const [removed, setRemoved] = useState<RemovedLine | null>(null);

  if (candidates && seededFor !== seedKey) {
    setSeededFor(seedKey);
    setLines(fillLines(candidates));
    setRemovedIds(new Set());
    setRemoved(null);
  }

  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removed]);

  const skip = new Set([...lines.map((line) => line.productId), ...removedIds]);
  const more = candidates ? fillLines(candidates, skip) : [];

  return {
    lines,
    removed,
    /** How many more "Add more from low stock" would add (five at most). */
    moreCount: more.length,
    setQty: (productId: string, qty: number) => setLines((now) => setLineQty(now, productId, qty)),
    remove: (productId: string) => {
      const next = removeLine(lines, productId);
      setLines(next.lines);
      if (next.removed) {
        setRemoved(next.removed);
        setRemovedIds((ids) => new Set([...ids, productId]));
      }
    },
    undo: () => {
      if (!removed) return;
      setLines((now) => restoreLine(now, removed));
      setRemovedIds((ids) => new Set([...ids].filter((id) => id !== removed.line.productId)));
      setRemoved(null);
    },
    addMore: () => setLines((now) => addLines(now, more)),
    add: (line: FormLine) => {
      setLines((now) => addLines(now, [line]));
      setRemovedIds((ids) => new Set([...ids].filter((id) => id !== line.productId)));
    },
  };
}

export type FormLines = ReturnType<typeof useFormLines>;

/**
 * The products on a form: each with its stock line, a − / + amount (left out for a stocktake)
 * and Remove. Under them, Undo for the last one removed, and "Add more from low stock".
 */
export function LineList({
  form,
  unitWord,
  showQty = true,
  emptyText,
  lineNote,
}: {
  form: FormLines;
  unitWord?: string;
  showQty?: boolean;
  emptyText: string;
  /** Extra words under a line, such as "No price from this supplier". */
  lineNote?: (line: FormLine) => string | null;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const unit = unitWord ?? t(words.units);
  return (
    <View style={styles.lines}>
      {form.lines.length === 0 ? <Text style={styles.muted}>{emptyText}</Text> : null}
      {form.lines.map((line) => {
        const note = lineNote?.(line) ?? null;
        return (
          <View key={line.productId} style={styles.line}>
            <View style={styles.lineText}>
              <Text style={styles.lineName} numberOfLines={2}>
                {line.name}
              </Text>
              <Text style={styles.muted} numberOfLines={2}>
                {line.hint}
              </Text>
              {note ? <Text style={styles.problemText}>{note}</Text> : null}
            </View>
            {showQty ? (
              <Stepper
                value={line.qty}
                label={t(words.unitsOf, { unit, name: line.name })}
                onChange={(qty) => form.setQty(line.productId, qty)}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(words.remove, { name: line.name })}
              hitSlop={8}
              onPress={() => form.remove(line.productId)}
              style={styles.iconButton}
            >
              <Feather name="x" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
        );
      })}
      {form.removed ? (
        <View style={styles.undo} accessibilityLiveRegion="polite">
          <Text style={styles.undoText} numberOfLines={1}>
            {removedText(form.removed)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(words.undo)}
            onPress={form.undo}
            style={styles.undoButton}
          >
            <Text style={styles.link}>{t(words.undo)}</Text>
          </Pressable>
        </View>
      ) : null}
      {form.moreCount > 0 ? (
        <Pressable accessibilityRole="button" onPress={form.addMore} style={styles.textButton}>
          <Feather name="plus" size={16} color={colors.accent} />
          <Text style={styles.link}>
            {t(words.addMoreLow, { count: Math.min(form.moreCount, NEW_WORK_FILL_MAX) })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Stepper({
  value,
  label,
  onChange,
}: {
  value: number;
  label: string;
  onChange: (qty: number) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(String(value));
  }
  const commit = () => {
    const qty = Number(text);
    if (!text || !Number.isFinite(qty) || qty < 1) setText(String(value));
    else onChange(qty);
  };
  return (
    <View style={styles.stepper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(words.fewer, { label })}
        disabled={value <= 1}
        onPress={() => onChange(value - 1)}
        style={[styles.stepButton, value <= 1 && styles.dim]}
      >
        <Feather name="minus" size={18} color={colors.text} />
      </Pressable>
      <TextInput
        value={text}
        onChangeText={(next) => setText(next.replace(/[^\d]/g, "").slice(0, 6))}
        onEndEditing={commit}
        onBlur={commit}
        keyboardType="number-pad"
        style={styles.qty}
        accessibilityLabel={label}
        selectTextOnFocus
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(words.more, { label })}
        disabled={value >= LINE_MAX_QTY}
        onPress={() => onChange(value + 1)}
        style={[styles.stepButton, value >= LINE_MAX_QTY && styles.dim]}
      >
        <Feather name="plus" size={18} color={colors.text} />
      </Pressable>
    </View>
  );
}

/**
 * "Add a product": search by name or barcode at the branch, then tap a result. `pickProblem`
 * can turn a product away (such as one the supplier has no price for) with its reason.
 */
export function ProductSearch({
  branchId,
  onPick,
  pickProblem,
}: {
  branchId: string;
  onPick: (row: StockListRow) => void;
  pickProblem?: (row: StockListRow) => string | null;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const results = useQuery({
    queryKey: ["new-work", "search", branchId, q],
    queryFn: ({ signal }) => searchProducts(api, branchId, q, signal),
    enabled: open && q.length >= 2,
    staleTime: 30_000,
  });

  if (!open) {
    return (
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.textButton}>
        <Feather name="search" size={16} color={colors.accent} />
        <Text style={styles.link}>{t(words.addProduct)}</Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.search}>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder={t(words.nameOrBarcode)}
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        accessibilityLabel={t(words.searchProduct)}
        autoCorrect={false}
        autoFocus
      />
      {problem ? <Text style={styles.problemText}>{problem}</Text> : null}
      {q.length >= 2 && results.isPending ? <ActivityIndicator color={colors.accent} /> : null}
      {results.error ? (
        <Text style={styles.problemText}>
          {results.error instanceof Error ? results.error.message : t(words.searchFailed)}
        </Text>
      ) : null}
      {results.data && results.data.length === 0 ? (
        <Text style={styles.muted}>{t(words.nothingMatches)}</Text>
      ) : null}
      {(results.data ?? []).map((row) => (
        <Pressable
          key={row.productId}
          accessibilityRole="button"
          onPress={() => {
            const why = pickProblem?.(row) ?? null;
            if (why) {
              setProblem(why);
              return;
            }
            setProblem(null);
            onPick(row);
            setText("");
            setOpen(false);
          }}
          style={styles.result}
        >
          <Text style={styles.lineName} numberOfLines={1}>
            {row.product.name}
          </Text>
          <Text style={styles.muted}>
            {row.availableQty <= 0
              ? t(words.noneLeft)
              : t(words.countLeft, { count: row.availableQty })}
          </Text>
        </Pressable>
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setOpen(false);
          setText("");
          setProblem(null);
        }}
        style={styles.textButton}
      >
        <Text style={styles.link}>{t(words.closeSearch)}</Text>
      </Pressable>
    </View>
  );
}

/** A labelled part of a form. */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string | null;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {hint ? <Text style={styles.muted}>{hint}</Text> : null}
    </View>
  );
}

/** One choice from a row of chips that scrolls sideways. */
export function ChipRow<T extends string>({
  options,
  value,
  onChange,
  wrap = false,
}: {
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  wrap?: boolean;
}) {
  const styles = useStyles();
  const chips = options.map((option) => (
    <FilterChip
      key={option.value}
      label={option.label}
      selected={option.value === value}
      onPress={() => onChange(option.value)}
    />
  ));
  if (wrap) return <View style={styles.wrap}>{chips}</View>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chips}
    >
      {chips}
    </ScrollView>
  );
}

/** A plain text box in the form's style. */
export function FormInput({
  value,
  onChange,
  placeholder,
  maxLength,
  multiline = false,
  label,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  maxLength?: number;
  multiline?: boolean;
  label: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={colors.textMuted}
      maxLength={maxLength}
      multiline={multiline}
      style={[styles.input, multiline && styles.multiline]}
      accessibilityLabel={label}
    />
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  lines: { gap: 8 },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  lineText: { flex: 1, gap: 2 },
  lineName: { fontSize: 15, fontWeight: "600", color: colors.text },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  problemText: { fontSize: 13, color: tones.dangerInk, lineHeight: 18 },
  iconButton: { width: 36, height: 44, alignItems: "center", justifyContent: "center" },
  stepper: { flexDirection: "row", alignItems: "center", gap: 2 },
  stepButton: {
    width: 36,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.accentSoft,
  },
  qty: {
    minWidth: 52,
    height: 40,
    textAlign: "center",
    fontSize: 16,
    color: colors.text,
    borderWidth: 1,
    borderColor: palette.field,
    borderRadius: 10,
    paddingHorizontal: 4,
  },
  dim: { opacity: 0.4 },
  undo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: palette.info,
  },
  undoText: { flex: 1, fontSize: 14, color: colors.text },
  undoButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  textButton: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  link: { fontSize: 15, fontWeight: "600", color: colors.accent },
  search: { gap: 8 },
  result: {
    minHeight: 48,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 2,
  },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600", color: colors.textMuted },
  chips: { gap: 8, paddingVertical: 2 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: palette.field,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.text,
  },
  multiline: { minHeight: 72, paddingTop: 12, textAlignVertical: "top" },
}));
