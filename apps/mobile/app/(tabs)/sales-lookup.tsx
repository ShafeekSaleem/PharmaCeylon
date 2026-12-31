import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { api } from "../../src/api";
import { saleDetailQuery, saleSearchQuery, type SaleHit } from "../../src/api/sales-lookup";
import { t } from "../../src/i18n";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { ownerLookupWords } from "../../src/owner/ownerLookup.words";
import {
  hitAmount,
  hitLine,
  itemLine,
  paymentLine,
  saleSearchOf,
  searchHint,
  statusWord,
} from "../../src/owner/sales";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { LoadProblem, useCardStyle, WebLink } from "../../src/ui/bits";
import { formatMoney } from "../../src/ui/format";
import { animateNextLayout, PressableRow } from "../../src/ui/motion";

/**
 * Phone plan Phase 3 item 4: find a sale by invoice number or customer phone, to answer a
 * complaint. Read only: refunds and voids stay at the counter (D6). Uses the web Sales page's
 * own reads, so it shows what the person may see there.
 */
export default function SalesLookupScreen() {
  const styles = useStyles();
  const card = useCardStyle();
  const { colors } = useTheme();
  const { branchId, label } = useScope();
  const [typed, setTyped] = useState("");
  const [sent, setSent] = useState<string>("");
  const [open, setOpen] = useState<string | null>(null);
  const search = saleSearchOf(sent);
  const hits = useQuery({
    ...saleSearchQuery(api, branchId, search ?? { by: "invoice", text: "" }),
    enabled: search !== null,
  });
  const hint = searchHint(saleSearchOf(typed), typed);

  return (
    <OwnerFrame title={t(ownerWords.toolSalesTitle)} reference={label} testID="owner-sales">
      <View style={styles.search}>
        <Feather name="search" size={18} color={colors.textMuted} />
        <TextInput
          value={typed}
          onChangeText={setTyped}
          placeholder={t(ownerLookupWords.salesSearchPlaceholder)}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t(ownerLookupWords.salesSearchPlaceholder)}
          autoCorrect={false}
          autoCapitalize="characters"
          returnKeyType="search"
          onSubmitEditing={() => {
            setOpen(null);
            setSent(typed);
          }}
          style={styles.searchInput}
        />
        {typed ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(ownerWords.clearSearch)}
            hitSlop={8}
            onPress={() => {
              setTyped("");
              setSent("");
            }}
          >
            <Feather name="x-circle" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {hint && !search ? <Text style={styles.muted}>{hint}</Text> : null}

      {!search ? null : hits.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : hits.error ? (
        <LoadProblem
          message={
            hits.error instanceof Error && hits.error.message
              ? hits.error.message
              : t(ownerLookupWords.salesLoadProblem)
          }
          onRetry={() => void hits.refetch()}
        />
      ) : hits.data.items.length === 0 ? (
        <Text style={styles.muted}>
          {t(
            search.by === "phone"
              ? ownerLookupWords.salesNoPhoneHits
              : ownerLookupWords.salesNoInvoiceHits,
          )}
        </Text>
      ) : (
        <>
          {hits.data.total > hits.data.items.length ? (
            <Text style={styles.muted}>
              {t(ownerLookupWords.salesShowingNewest, {
                shown: hits.data.items.length,
                total: hits.data.total,
              })}
            </Text>
          ) : null}
          <View style={[card, styles.list]}>
            {hits.data.items.map((hit, index) => (
              <HitRow
                key={hit.id}
                hit={hit}
                first={index === 0}
                open={open === hit.id}
                onToggle={() => {
                  animateNextLayout();
                  setOpen(open === hit.id ? null : hit.id);
                }}
              />
            ))}
          </View>
        </>
      )}
    </OwnerFrame>
  );
}

function HitRow({
  hit,
  first,
  open,
  onToggle,
}: {
  hit: SaleHit;
  first: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={!first && styles.divider}>
      <PressableRow
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${hit.invoiceNo}. ${hitLine(hit)}. ${hitAmount(hit)}`}
        onPress={onToggle}
        style={styles.row}
      >
        <View style={styles.grow}>
          <Text style={styles.name} numberOfLines={1}>
            {hit.invoiceNo}
            {hit.status !== "posted" ? ` · ${statusWord(hit.status)}` : ""}
          </Text>
          <Text style={styles.details} numberOfLines={1}>
            {hitLine(hit)}
          </Text>
          {hit.customerName ? (
            <Text style={styles.details} numberOfLines={1}>
              {hit.customerName}
            </Text>
          ) : null}
        </View>
        <Text style={styles.amount}>{hitAmount(hit)}</Text>
        <Feather name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.textMuted} />
      </PressableRow>
      {open ? <SaleDetails id={hit.id} /> : null}
    </View>
  );
}

function SaleDetails({ id }: { id: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const detail = useQuery(saleDetailQuery(api, id));
  if (detail.isPending) return <ActivityIndicator color={colors.accent} style={styles.pad} />;
  if (detail.error) {
    return (
      <View style={styles.pad}>
        <LoadProblem
          message={t(ownerLookupWords.salesLoadSaleProblem)}
          onRetry={() => void detail.refetch()}
        />
      </View>
    );
  }
  const sale = detail.data;
  return (
    <View style={[styles.pad, styles.details]}>
      {sale.items.map((item) => (
        <Text key={item.id} style={styles.line}>
          {itemLine(item)}
        </Text>
      ))}
      <Text style={[styles.line, styles.total]}>{t(ownerLookupWords.salesTotal, { amount: formatMoney(Number(sale.grandTotal)) })}</Text>
      {sale.payments.map((payment) => (
        <Text key={payment.id} style={styles.line}>
          {paymentLine(payment)}
        </Text>
      ))}
      {sale.refunds.map((refund) => (
        <Text key={refund.id} style={styles.line}>
          {t(ownerLookupWords.salesRefund, {
            number: refund.returnNumber,
            amount: formatMoney(Number(refund.amount)),
          })}
        </Text>
      ))}
      <Text style={styles.line}>
        {[
          t(ownerLookupWords.salesSoldBy, { name: sale.seller.fullName }),
          sale.dispenser && sale.dispenser.id !== sale.seller.id
            ? t(ownerLookupWords.salesDispensedBy, { name: sale.dispenser.fullName })
            : null,
          sale.prescription ? t(ownerLookupWords.salesWithPrescription) : null,
        ]
          .filter(Boolean)
          .join(", ")}
      </Text>
      {sale.customer ? (
        <Text style={styles.line}>
          {[sale.customer.fullName, sale.customer.phone].filter(Boolean).join(" · ")}
        </Text>
      ) : null}
      <WebLink path={`/sales?sale=${encodeURIComponent(sale.id)}`} label={t(ownerWords.openOnWeb)} />
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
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
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  list: { paddingVertical: 4, paddingHorizontal: 0 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 56,
  },
  grow: { flex: 1 },
  name: { fontSize: 15, fontWeight: "600", color: colors.text },
  details: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  amount: { fontSize: 14, fontWeight: "600", color: colors.text },
  pad: { paddingHorizontal: 16, paddingBottom: 12, gap: 4 },
  line: { fontSize: 13, color: colors.text, lineHeight: 19 },
  total: { fontWeight: "700", marginTop: 4 },
}));
