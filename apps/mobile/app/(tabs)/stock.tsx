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
  productStockQuery,
  STOCK_CHIPS,
  type StockChip,
  stockCountsQuery,
  type StockListRow,
  stockPageCount,
  type StockListResponse,
  stockPageQuery,
} from "../../src/api/stock";
import { useScope } from "../../src/scope";
import { AskBranch } from "../../src/stock/AskBranch";
import { BarcodeScanner } from "../../src/stock/BarcodeScanner";
import { isKeptStockKey, keptMatches } from "../../src/stock/kept";
import {
  batchRow,
  elsewhereText,
  emptyStockText,
  formIcon,
  heldUnits,
  otherBranchLabel,
  pageRangeText,
  productLine,
  quantityText,
  sheetSubtitle,
  sortOtherBranches,
  stockNote,
  stockTag,
  type StockTone,
  unitWord,
} from "../../src/stock/presentation";
import { makeStyles, useTheme } from "../../src/theme";
import { BottomSheet } from "../../src/ui/BottomSheet";
import { FilterChip, LoadProblem, UpdatedLabel, WebLink } from "../../src/ui/bits";
import { EnterRow, PressableRow } from "../../src/ui/motion";
import { ScreenHeader } from "../../src/ui/ScreenHeader";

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
          <Text style={styles.lookInLabel}>Looking in</Text>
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
          placeholder="Product or generic name"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Search products"
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          onSubmitEditing={() => setSearch(typed.trim())}
          style={styles.searchInput}
        />
        {typed ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear the search"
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
          accessibilityLabel="Scan a barcode"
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
            label={option.label}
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
            {kept
              ? "Offline. Searching the products kept on this phone, with the last numbers read."
              : "Offline. These are the last numbers read."}
          </Text>
        </View>
      ) : null}
    </View>
  );

  const range = pageRangeText(list.data?.skip ?? 0, rows.length, total);

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Stock"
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
                : "Couldn't load stock."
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
                {kept
                  ? "None of the products kept on this phone match. Try again with a signal."
                  : emptyStockText(chip, search)}
              </Text>
            </View>
          }
          ListFooterComponent={
            pageCount > 1 && !kept ? (
              <View style={styles.pager}>
                <PressableRow
                  feel="button"
                  accessibilityRole="button"
                  accessibilityLabel="Previous page"
                  accessibilityState={{ disabled: page === 0 || turning }}
                  disabled={page === 0 || turning}
                  onPress={() => goToPage(page - 1)}
                  style={[styles.pageButton, page === 0 && styles.pageButtonOff]}
                >
                  <Feather name="chevron-left" size={18} color={colors.accent} />
                  <Text style={styles.pageButtonText}>Previous</Text>
                </PressableRow>
                <View style={styles.pageMiddle}>
                  {turning ? (
                    <ActivityIndicator color={colors.accent} />
                  ) : (
                    <>
                      <Text style={styles.pageNumber}>
                        Page {page + 1} of {pageCount}
                      </Text>
                      {range ? <Text style={styles.footnote}>{range}</Text> : null}
                    </>
                  )}
                </View>
                <PressableRow
                  feel="button"
                  accessibilityRole="button"
                  accessibilityLabel="Next page"
                  accessibilityState={{ disabled: page >= pageCount - 1 || turning }}
                  disabled={page >= pageCount - 1 || turning}
                  onPress={() => goToPage(page + 1)}
                  style={[styles.pageButton, page >= pageCount - 1 && styles.pageButtonOff]}
                >
                  <Text style={styles.pageButtonText}>Next</Text>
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

function useToneColors(tone: StockTone) {
  const { palette, tones } = useTheme();
  if (tone === "danger") return { bg: tones.dangerBg, ink: tones.dangerInk };
  if (tone === "warn") return { bg: tones.warnBg, ink: tones.warnInk };
  return { bg: palette.successSoft, ink: palette.success };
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
      accessibilityLabel={`${row.product.name}, ${quantityText(row.availableQty)} ${unit} to sell, ${tag.text}`}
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

function ProductSheet({
  row,
  branchId,
  onClose,
}: {
  row: StockListRow;
  branchId: string;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const detail = useQuery(productStockQuery(api, branchId, row.productId));
  const data = detail.data;
  const product = data?.product ?? row.product;
  const totals = data?.totals ?? {
    onHand: row.qtyOnHand,
    available: row.availableQty,
    quarantined: row.quarantinedQty,
    reserved: row.reservedQty,
    expired: row.expiredQty,
    incoming: 0,
    onOrder: 0,
  };
  const note = data ? stockNote(data) : null;
  const noteLook = useToneColors(note?.tone ?? "warn");
  const status = data?.stockStatus ?? row.stockStatus;
  const availableColor =
    status === "out" ? tones.dangerInk : status === "low" ? tones.warnInk : colors.text;
  const others = data
    ? sortOtherBranches(data.otherBranches)
    : sortOtherBranches(row.otherBranches);
  const subtitle = sheetSubtitle(product);

  return (
    <View style={styles.sheet}>
      <View style={styles.sheetTop}>
        <View style={styles.sheetTitles}>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            {product.name}
          </Text>
          {subtitle ? <Text style={styles.line}>{subtitle}</Text> : null}
        </View>
        <PressableRow
          feel="button"
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={styles.close}
        >
          <Feather name="x" size={18} color={colors.textMuted} />
        </PressableRow>
      </View>

      <View style={styles.tiles}>
        <Tile label="Can sell" value={quantityText(totals.available)} color={availableColor} />
        <Tile label="On shelf" value={quantityText(totals.onHand)} />
        <Tile label="Held" value={quantityText(heldUnits(totals))} />
      </View>

      {note ? (
        <View style={[styles.note, { backgroundColor: noteLook.bg }]}>
          <Text style={[styles.noteText, { color: noteLook.ink }]}>{note.text}</Text>
        </View>
      ) : null}

      {totals.incoming > 0 || totals.onOrder > 0 ? (
        <Text style={styles.line}>
          {[
            totals.incoming > 0
              ? `${quantityText(totals.incoming)} on the way from a branch`
              : null,
            totals.onOrder > 0 ? `${quantityText(totals.onOrder)} on order from suppliers` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      ) : null}

      <View style={styles.block}>
        <Text style={styles.blockTitle}>Batches here</Text>
        {detail.isPending ? (
          <ActivityIndicator color={colors.accent} style={styles.sheetLoading} />
        ) : !data ? (
          <Text style={styles.line}>
            {isNetworkError(detail.error)
              ? "Batches need a connection."
              : "Couldn't load the batches."}
          </Text>
        ) : data.batches.length === 0 ? (
          <View style={styles.batches}>
            <Text style={[styles.line, styles.batchEmpty]}>No stock left here.</Text>
          </View>
        ) : (
          <View style={styles.batches}>
            {data.batches.map((batch, index) => {
              const shown = batchRow(batch);
              return (
                <View
                  key={batch.id}
                  style={[styles.batch, index > 0 && styles.rowDivider]}
                  accessible
                  accessibilityLabel={`Batch ${shown.no}, expires ${shown.expiry}, ${shown.qty} on hand${shown.price ? `, ${shown.price} each` : ""}${shown.status ? `, ${shown.status}` : ""}`}
                >
                  <Text style={styles.batchNo} numberOfLines={1}>
                    {shown.no}
                  </Text>
                  <Text
                    style={[styles.batchCell, shown.soon && styles.batchSoon]}
                    numberOfLines={1}
                  >
                    {shown.status ?? shown.expiry}
                  </Text>
                  <Text style={[styles.batchCell, styles.batchRight]}>{shown.qty}</Text>
                  <Text style={[styles.batchCell, styles.batchRight, styles.batchPrice]}>
                    {shown.price ?? ""}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {others.length ? (
        <View style={styles.block}>
          <Text style={styles.blockTitle}>Other branches</Text>
          <View style={styles.others}>
            {others.map((branch) => (
              <View key={branch.branchId} style={styles.other}>
                <Feather
                  name="map-pin"
                  size={13}
                  color={branch.available > 0 ? colors.text : colors.textMuted}
                />
                <Text
                  style={[styles.otherText, branch.available <= 0 && styles.otherNone]}
                  numberOfLines={1}
                >
                  {otherBranchLabel(branch)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <AskBranch
        branchId={branchId}
        productId={row.productId}
        unit={product.unit}
        stockStatus={status}
        reorderGap={row.reorderGap}
        others={others}
      />

      <WebLink path={`/inventory?productId=${encodeURIComponent(row.productId)}`} />
    </View>
  );
}

function Tile({ label, value, color }: { label: string; value: string; color?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={[styles.tileValue, color ? { color } : null]}>{value}</Text>
    </View>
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
  sheet: { gap: 14 },
  sheetTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  sheetTitles: { flex: 1, gap: 2 },
  sheetTitle: { fontSize: 20, fontWeight: "600", color: colors.text, lineHeight: 26 },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.info,
    alignItems: "center",
    justifyContent: "center",
  },
  tiles: { flexDirection: "row", gap: 8 },
  tile: {
    flex: 1,
    gap: 2,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: palette.info,
  },
  tileLabel: { fontSize: 12, color: colors.textMuted },
  tileValue: {
    fontSize: 22,
    fontWeight: "600",
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  note: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 },
  noteText: { fontSize: 14, lineHeight: 20 },
  block: { gap: 6 },
  blockTitle: {
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.7,
    textTransform: "uppercase",
    color: colors.textMuted,
  },
  sheetLoading: { marginVertical: 12 },
  batches: { borderWidth: 1, borderColor: colors.line, borderRadius: 14, overflow: "hidden" },
  batchEmpty: { padding: 12 },
  batch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  batchNo: { flex: 1, fontSize: 13, fontFamily: "monospace", color: colors.textMuted },
  batchCell: { flex: 1, fontSize: 13, color: colors.text },
  batchSoon: { color: tones.warnInk, fontWeight: "600" },
  batchRight: { textAlign: "right", fontVariant: ["tabular-nums"] },
  batchPrice: { color: colors.textMuted },
  others: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  other: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
  },
  otherText: { fontSize: 13, color: colors.text },
  otherNone: { color: colors.textMuted },
}));
