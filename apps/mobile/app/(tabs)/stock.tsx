import { Feather } from "@expo/vector-icons";
import { type QueryKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { api, connection, isNetworkError, useConnection } from "../../src/api";
import {
  STOCK_CHIPS,
  type StockChip,
  stockCountsQuery,
  type StockListRow,
  stockPageCount,
  type StockListResponse,
  stockPageQuery,
} from "../../src/api/stock";
import { type Phrase, t } from "../../src/i18n";
import { useScope } from "../../src/scope";
import { BarcodeScanner } from "../../src/stock/BarcodeScanner";
import { isKeptStockKey, keptMatches } from "../../src/stock/kept";
import { ProductSheet, useToneColors } from "../../src/stock/ProductSheet";
import {
  elsewhereText,
  emptyStockText,
  formIcon,
  pageRangeText,
  productLine,
  quantityText,
  stockTag,
  type StockTone,
  unitWord,
} from "../../src/stock/presentation";
import { stockWords as words } from "../../src/stock/stock.words";
import { makeStyles, useTheme } from "../../src/theme";
import { BottomSheet } from "../../src/ui/BottomSheet";
import { FilterChip, LoadProblem, UpdatedLabel } from "../../src/ui/bits";
import { EnterRow, PressableRow } from "../../src/ui/motion";
import { ScreenHeader } from "../../src/ui/ScreenHeader";

/** The chips' words, in the phone's language (`STOCK_CHIPS` keeps the English). */
const CHIP_WORDS: Record<StockChip, Phrase> = {
  all: words.chipAll,
  low: words.chipLow,
  out: words.chipOut,
  expiring: words.chipExpiring,
};

/** How long typing pauses before the search runs. */
const SEARCH_PAUSE_MS = 300;

/**
 * Stock (Dec 15 mockups, option 2): search a product by name or generic name and see what can be
 * sold here, its batches, and how much the other branches have. The one thing it sends is a
 * request for another branch to send stock (option 4); changes to stock itself are made at the
 * counter or on the web. Under "All branches" the person picks which branch to
 * look in, and the others show as "Also at".
 *
 * Phone plan Phase 3 item 7: the scan button reads a pack's barcode and searches for it, opening
 * the product straight away when exactly one matches. The first pages of each chip are kept in
 * the offline copy, so with no signal a search looks through those kept products instead.
 */
export default function StockScreen() {
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const { ready, branchId: pickedBranch, overview, shownBranches } = useScope();
  const [lookIn, setLookIn] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState<StockChip>("all");
  const [page, setPage] = useState(0);
  const [opened, setOpened] = useState<StockListRow | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [scanning, setScanning] = useState(false);
  // The search a scan started, so its one match opens by itself.
  const [scannedSearch, setScannedSearch] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const listRef = useRef<FlatList<StockListRow>>(null);

  // A "Low stock" chip on Today opens this tab on Low (or Out) for that branch (Dec 17). The
  // params are cleared once applied, so the same chip tapped again opens it again.
  const params = useLocalSearchParams<{ branch?: string; chip?: string }>();
  const asked = params.branch || params.chip ? `${params.branch ?? ""}|${params.chip ?? ""}` : "";
  const [seenAsk, setSeenAsk] = useState("");
  if (asked !== seenAsk) {
    setSeenAsk(asked);
    if (asked) {
      const wanted = STOCK_CHIPS.find((option) => option.chip === params.chip);
      if (wanted) setChip(wanted.chip);
      if (params.branch) setLookIn(params.branch);
      setTyped("");
      setSearch("");
    }
  }
  useEffect(() => {
    if (asked) router.setParams({ branch: undefined, chip: undefined });
  }, [asked]);

  // Phase 4 item 4: the "Stock search" home screen shortcut opens this tab with the search box
  // ready to type in. The param is cleared once used, so the next shortcut works again.
  const searchRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  useEffect(() => {
    if (focus !== "search") return;
    router.setParams({ focus: undefined });
    const timer = setTimeout(() => searchRef.current?.focus(), 300);
    return () => clearTimeout(timer);
  }, [focus]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const branchId =
    pickedBranch ??
    shownBranches.find((branch) => branch.id === lookIn)?.id ??
    shownBranches[0]?.id ??
    null;

  // Back to the first page whenever the branch, chip or search changes.
  const listKey = `${branchId ?? ""}|${chip}|${search}`;
  const [seenListKey, setSeenListKey] = useState(listKey);
  if (listKey !== seenListKey) {
    setSeenListKey(listKey);
    setPage(0);
  }

  const list = useQuery({
    ...stockPageQuery(api, branchId ?? "", chip, search, page),
    enabled: ready && branchId !== null,
  });
  const counts = useQuery({
    ...stockCountsQuery(api, branchId ?? ""),
    enabled: ready && branchId !== null,
  });

  const unreachable = useConnection(connection) === "offline";
  // With no signal, a search the phone hasn't run before looks through the kept pages.
  const searchingKept =
    search !== "" && !list.data && (unreachable || isNetworkError(list.error));
  const kept = useMemo(() => {
    if (!searchingKept || branchId === null) return null;
    const pages = queryClient
      .getQueriesData<StockListResponse>({ queryKey: ["stock", "list", branchId] as QueryKey })
      .filter(([key]) => isKeptStockKey(key))
      .map(([, data]) => data);
    return keptMatches(pages, search);
  }, [searchingKept, branchId, search, queryClient]);

  const rows = kept ?? list.data?.items ?? [];
  const total = kept ? kept.length : (list.data?.total ?? 0);
  const pageCount = stockPageCount(total);
  const offline =
    (unreachable || isNetworkError(list.error)) && (list.data !== undefined || kept !== null);

  // A scan that finds exactly one product opens it, once its search has an answer.
  const scanAnswered =
    scannedSearch !== null &&
    scannedSearch === search &&
    (kept !== null || list.error !== null || (!list.isPending && !list.isPlaceholderData));
  if (scanAnswered) {
    setScannedSearch(null);
    if (rows.length === 1) setOpened(rows[0]);
  }
  // The page on screen stays while the one asked for loads.
  const turning = list.isPlaceholderData;

  function goToPage(next: number) {
    setPage(Math.min(Math.max(0, next), pageCount - 1));
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }

  async function refresh() {
    setRefreshing(true);
    await Promise.all([list.refetch(), counts.refetch()]);
    setRefreshing(false);
  }

  const header = (
    <View style={styles.headerBlock}>
      {overview && shownBranches.length > 1 ? (
        <View style={styles.lookIn}>
          <Text style={styles.lookInLabel}>{t(words.lookingIn)}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {shownBranches.map((branch) => (
              <FilterChip
                key={branch.id}
                label={branch.name}
                selected={branch.id === branchId}
                onPress={() => setLookIn(branch.id)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}
      <View style={styles.search}>
        <Feather name="search" size={18} color={colors.textMuted} />
        <TextInput
          ref={searchRef}
          value={typed}
          onChangeText={setTyped}
          placeholder={t(words.searchPlaceholder)}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t(words.searchLabel)}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          onSubmitEditing={() => setSearch(typed.trim())}
          style={styles.searchInput}
        />
        {typed ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(words.clearSearch)}
            hitSlop={8}
            onPress={() => {
              setTyped("");
              setSearch("");
            }}
          >
            <Feather name="x-circle" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(words.scanBarcode)}
          hitSlop={8}
          onPress={() => setScanning(true)}
        >
          <Feather name="maximize" size={20} color={colors.accent} />
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {STOCK_CHIPS.map((option) => (
          <FilterChip
            key={option.chip}
            label={t(CHIP_WORDS[option.chip])}
            count={counts.data ? counts.data[option.chip] : undefined}
            selected={chip === option.chip}
            onPress={() => setChip(option.chip)}
          />
        ))}
      </ScrollView>
      {offline ? (
        <View style={styles.offline}>
          <Feather name="wifi-off" size={18} color={tones.warnInk} />
          <Text style={styles.offlineText}>
            {kept ? t(words.offlineKept) : t(words.offlineLast)}
          </Text>
        </View>
      ) : null}
    </View>
  );

  const range = pageRangeText(list.data?.skip ?? 0, rows.length, total);

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={t(words.title)}
        status={list.data ? <UpdatedLabel at={list.dataUpdatedAt} /> : null}
      />
      {!ready || branchId === null || (list.isPending && !list.error && kept === null) ? (
        <View style={styles.pad}>
          {header}
          <ActivityIndicator color={colors.accent} style={styles.loading} />
        </View>
      ) : !list.data && kept === null ? (
        <View style={styles.pad}>
          {header}
          <LoadProblem
            message={
              list.error instanceof Error && list.error.message
                ? list.error.message
                : t(words.loadFailed)
            }
            onRetry={() => void refresh()}
          />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={rows}
          keyExtractor={(row) => row.productId}
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              colors={[colors.accent]}
            />
          }
          renderItem={({ item: row, index }) => (
            <EnterRow index={index}>
              <ProductRow
                row={row}
                first={index === 0}
                last={index === rows.length - 1}
                onOpen={() => setOpened(row)}
              />
            </EnterRow>
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Feather name="package" size={28} color={colors.textMuted} />
              <Text style={styles.emptyText}>
                {kept ? t(words.noKeptMatch) : emptyStockText(chip, search)}
              </Text>
            </View>
          }
          ListFooterComponent={
            pageCount > 1 && !kept ? (
              <View style={styles.pager}>
                <PressableRow
                  feel="button"
                  accessibilityRole="button"
                  accessibilityLabel={t(words.previousPage)}
                  accessibilityState={{ disabled: page === 0 || turning }}
                  disabled={page === 0 || turning}
                  onPress={() => goToPage(page - 1)}
                  style={[styles.pageButton, page === 0 && styles.pageButtonOff]}
                >
                  <Feather name="chevron-left" size={18} color={colors.accent} />
                  <Text style={styles.pageButtonText}>{t(words.previous)}</Text>
                </PressableRow>
                <View style={styles.pageMiddle}>
                  {turning ? (
                    <ActivityIndicator color={colors.accent} />
                  ) : (
                    <>
                      <Text style={styles.pageNumber}>
                        {t(words.pageOf, { page: page + 1, count: pageCount })}
                      </Text>
                      {range ? <Text style={styles.footnote}>{range}</Text> : null}
                    </>
                  )}
                </View>
                <PressableRow
                  feel="button"
                  accessibilityRole="button"
                  accessibilityLabel={t(words.nextPage)}
                  accessibilityState={{ disabled: page >= pageCount - 1 || turning }}
                  disabled={page >= pageCount - 1 || turning}
                  onPress={() => goToPage(page + 1)}
                  style={[styles.pageButton, page >= pageCount - 1 && styles.pageButtonOff]}
                >
                  <Text style={styles.pageButtonText}>{t(words.next)}</Text>
                  <Feather name="chevron-right" size={18} color={colors.accent} />
                </PressableRow>
              </View>
            ) : undefined
          }
        />
      )}
      <BarcodeScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onScanned={(text) => {
          setScanning(false);
          setTyped(text);
          setSearch(text);
          setScannedSearch(text);
        }}
      />
      <BottomSheet visible={opened !== null} onClose={() => setOpened(null)}>
        {opened && branchId ? (
          <ProductSheet row={opened} branchId={branchId} onClose={() => setOpened(null)} />
        ) : null}
      </BottomSheet>
    </View>
  );
}

function StockTag({ tone, text }: { tone: StockTone; text: string }) {
  const styles = useStyles();
  const look = useToneColors(tone);
  return (
    <View style={[styles.tag, { backgroundColor: look.bg }]}>
      <Text style={[styles.tagText, { color: look.ink }]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

function ProductRow({
  row,
  first,
  last,
  onOpen,
}: {
  row: StockListRow;
  first: boolean;
  last: boolean;
  onOpen: () => void;
}) {
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const tag = stockTag(row);
  const elsewhere = elsewhereText(row.otherBranches);
  const line = productLine(row.product);
  const unit = unitWord(row.product.unit, row.availableQty);
  const qtyColor =
    row.stockStatus === "out"
      ? tones.dangerInk
      : row.stockStatus === "low"
        ? tones.warnInk
        : colors.text;
  return (
    <PressableRow
      accessibilityRole="button"
      accessibilityLabel={t(words.rowLabel, {
        name: row.product.name,
        qty: quantityText(row.availableQty),
        unit,
        tag: tag.text,
      })}
      onPress={onOpen}
      style={[
        styles.row,
        first && styles.rowFirst,
        last && styles.rowLast,
        !first && styles.rowDivider,
      ]}
    >
      <View style={styles.formIcon}>
        <Feather name={formIcon(row.product.dosageForm)} size={19} color={colors.textMuted} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>
          {row.product.name}
        </Text>
        {line ? (
          <Text style={styles.line} numberOfLines={1}>
            {line}
          </Text>
        ) : null}
        <View style={styles.tagLine}>
          <StockTag tone={tag.tone} text={tag.text} />
          {elsewhere ? (
            <Text style={styles.elsewhere} numberOfLines={1}>
              {elsewhere}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.qty}>
        <Text style={[styles.qtyNumber, { color: qtyColor }]}>
          {quantityText(row.availableQty)}
        </Text>
        <Text style={styles.qtyUnit}>{unit}</Text>
      </View>
    </PressableRow>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: 16 },
  headerBlock: { gap: 12, paddingBottom: 12 },
  lookIn: { gap: 6 },
  lookInLabel: { fontSize: 12, fontWeight: "600", color: colors.textMuted },
  chips: { gap: 8, paddingVertical: 2 },
  loading: { marginTop: 48 },
  list: { padding: 16 },
  search: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: palette.field,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 15, color: colors.text, paddingVertical: 0 },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tones.warnLine,
    backgroundColor: tones.warnBg,
  },
  offlineText: { flex: 1, fontSize: 14, color: tones.warnInk, lineHeight: 20 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.line,
  },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  rowLast: { borderBottomWidth: 1, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  formIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: palette.info,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, minWidth: 0, gap: 3 },
  name: { fontSize: 15, fontWeight: "600", color: colors.text },
  line: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  tagLine: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  tag: { height: 22, paddingHorizontal: 8, borderRadius: 11, justifyContent: "center" },
  tagText: { fontSize: 12, fontWeight: "600" },
  elsewhere: { flex: 1, minWidth: 0, fontSize: 12, color: colors.textMuted },
  qty: { alignItems: "flex-end", minWidth: 52 },
  qtyNumber: { fontSize: 20, fontWeight: "600", lineHeight: 24, fontVariant: ["tabular-nums"] },
  qtyUnit: { fontSize: 11, color: colors.textMuted },
  empty: { alignItems: "center", gap: 10, paddingVertical: 40 },
  emptyText: { fontSize: 15, color: colors.textMuted, textAlign: "center" },
  footnote: { fontSize: 12, color: colors.textMuted, textAlign: "center" },
  pager: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 14,
  },
  pageButton: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.accent,
  },
  pageButtonOff: { opacity: 0.35 },
  pageButtonText: { fontSize: 14, fontWeight: "600", color: colors.accent },
  pageMiddle: { flex: 1, alignItems: "center", gap: 2 },
  pageNumber: { fontSize: 14, fontWeight: "600", color: colors.text },
}));
