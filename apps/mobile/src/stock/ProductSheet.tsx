import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, Text, View } from "react-native";
import { api, isNetworkError } from "../api";
import { productStockQuery, type StockListRow } from "../api/stock";
import { makeStyles, useTheme } from "../theme";
import { WebLink } from "../ui/bits";
import { PressableRow } from "../ui/motion";
import { AskBranch } from "./AskBranch";
import {
  batchRow,
  heldUnits,
  otherBranchLabel,
  quantityText,
  sheetSubtitle,
  sortOtherBranches,
  stockNote,
  type StockTone,
} from "./presentation";

/**
 * The Stock tab's product sheet (`app/(tabs)/stock.tsx`): what can be sold here, on the shelf and
 * held, the note, the batches, the other branches, and "Ask <branch> to send".
 */

export function useToneColors(tone: StockTone) {
  const { palette, tones } = useTheme();
  if (tone === "danger") return { bg: tones.dangerBg, ink: tones.dangerInk };
  if (tone === "warn") return { bg: tones.warnBg, ink: tones.warnInk };
  return { bg: palette.successSoft, ink: palette.success };
}

export function ProductSheet({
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
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  line: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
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
