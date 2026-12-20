import { Feather } from "@expo/vector-icons";
import type { OwnerPayableSupplier } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { api } from "../../src/api";
import { paymentsDueQuery } from "../../src/api/payments";
import { t } from "../../src/i18n";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import {
  creditsLine,
  invoiceLine,
  PAYABLES_WEB_PATH,
  supplierLine,
  totalsFigures,
} from "../../src/owner/payments";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { LoadProblem, useCardStyle, WebLink } from "../../src/ui/bits";
import { formatMoney } from "../../src/ui/format";
import { animateNextLayout, PressableRow } from "../../src/ui/motion";

/**
 * Phone plan Phase 3 item 2: what is owed to each supplier, overdue first, owners only. Read
 * only: recording invoices and paying stay on the web.
 */
export default function PaymentsDueScreen() {
  const styles = useStyles();
  const card = useCardStyle();
  const { colors } = useTheme();
  const { branchId, label } = useScope();
  const payables = useQuery(paymentsDueQuery(api, branchId));
  const [open, setOpen] = useState<string | null>(null);

  return (
    <OwnerFrame
      title={t(ownerWords.toolPaymentsTitle)}
      reference={label}
      refreshing={payables.isRefetching}
      onRefresh={() => void payables.refetch()}
      testID="owner-payments"
    >
      {payables.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : payables.error ? (
        <LoadProblem
          message={
            payables.error instanceof Error && payables.error.message
              ? payables.error.message
              : t(ownerWords.paymentsLoadProblem)
          }
          onRetry={() => void payables.refetch()}
        />
      ) : (
        <>
          <View style={[card, styles.figures]}>
            {totalsFigures(payables.data).map((figure, index) => (
              <View key={figure.label} style={styles.figure}>
                <Text style={styles.figureLabel}>{figure.label}</Text>
                <Text
                  style={[
                    styles.figureValue,
                    index === 0 && payables.data.totals.overdue > 0 && styles.late,
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {figure.value}
                </Text>
              </View>
            ))}
          </View>
          {creditsLine(payables.data) ? (
            <Text style={styles.muted}>{creditsLine(payables.data)}</Text>
          ) : null}
          {payables.data.suppliers.length === 0 ? (
            <Text style={styles.muted}>{t(ownerWords.paymentsNothingOwedNow)}</Text>
          ) : (
            <View style={[card, styles.list]}>
              {payables.data.suppliers.map((supplier, index) => (
                <SupplierRow
                  key={supplier.supplierId}
                  supplier={supplier}
                  first={index === 0}
                  open={open === supplier.supplierId}
                  onToggle={() => {
                    animateNextLayout();
                    setOpen(open === supplier.supplierId ? null : supplier.supplierId);
                  }}
                />
              ))}
            </View>
          )}
          <WebLink path={PAYABLES_WEB_PATH} label={t(ownerWords.paymentsWebLink)} />
        </>
      )}
    </OwnerFrame>
  );
}

function SupplierRow({
  supplier,
  first,
  open,
  onToggle,
}: {
  supplier: OwnerPayableSupplier;
  first: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const total = supplier.overdue + supplier.dueThisWeek + supplier.later;
  return (
    <View style={[!first && styles.divider]}>
      <PressableRow
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${supplier.name}. ${supplierLine(supplier)}`}
        onPress={onToggle}
        style={styles.row}
      >
        <Feather
          name={supplier.overdue > 0 ? "alert-circle" : "truck"}
          size={18}
          color={supplier.overdue > 0 ? tones.dangerInk : colors.accent}
        />
        <View style={styles.grow}>
          <Text style={styles.name} numberOfLines={1}>
            {supplier.name}
          </Text>
          <Text style={styles.details} numberOfLines={1}>
            {supplierLine(supplier)}
          </Text>
        </View>
        <Text style={styles.amount}>{formatMoney(total)}</Text>
        <Feather name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.textMuted} />
      </PressableRow>
      {open
        ? supplier.invoices.map((invoice) => (
            <View key={invoice.id} style={styles.invoice}>
              <Text style={[styles.details, invoice.overdueDays > 0 && styles.late]}>
                {invoiceLine(invoice)}
              </Text>
              <Text style={styles.invoiceAmount}>{formatMoney(invoice.balance)}</Text>
            </View>
          ))
        : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, tones }) => ({
  figures: { flexDirection: "row", gap: 8 },
  figure: { flex: 1 },
  figureLabel: { fontSize: 12, color: colors.textMuted },
  figureValue: { fontSize: 16, fontWeight: "700", color: colors.text, marginTop: 4 },
  late: { color: tones.dangerInk },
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
  invoice: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 16,
    paddingLeft: 46,
    paddingBottom: 10,
  },
  invoiceAmount: { fontSize: 13, color: colors.text },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
}));
