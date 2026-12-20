import { Feather } from "@expo/vector-icons";
import {
  hasPermission,
  shouldOfferStockRequest,
  STOCK_REQUEST_TEXT_MAX,
  type StockRequestView,
} from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { api, isNetworkError, myPermissionsQuery } from "../api";
import { NETWORK_ERROR_MESSAGE } from "../api/client";
import { askBranchToSend, openStockRequestsQuery, stockRequestKeys } from "../api/stock-requests";
import { t } from "../i18n/words";
import { makeStyles, useTheme } from "../theme";
import { Button } from "../ui/Button";
import { FilterChip } from "../ui/bits";
import {
  askableBranches,
  askedText,
  askQtyHint,
  askQtyProblem,
  askSentText,
  openAskFor,
  suggestedAskQty,
} from "./ask";
import { stockWords as words } from "./stock.words";

type Branch = { branchId: string; name: string; available: number };

/**
 * "Ask <branch> to send" at the bottom of the Stock sheet (Dec 15 mockups, option 4). It shows
 * only when the web would offer Request transfer (the product is low or out here, another
 * branch can sell some, and the person holds `transfers.manage` at this branch). The branch asked
 * picks the batches and sends a normal transfer, or declines; nothing moves from the phone.
 */
export function AskBranch({
  branchId,
  productId,
  unit,
  stockStatus,
  reorderGap,
  others,
}: {
  branchId: string;
  productId: string;
  unit: string | null;
  stockStatus: string;
  reorderGap: number;
  others: readonly Branch[];
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const permissions = useQuery(myPermissionsQuery(api, branchId));
  const keys = permissions.data?.keys ?? [];
  const canAsk = hasPermission(keys, ["transfers.manage"]);
  const requests = useQuery({
    ...openStockRequestsQuery(api, branchId),
    enabled: hasPermission(keys, ["transfers.view", "transfers.manage"]),
  });
  const branches = askableBranches(others);
  const [asking, setAsking] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState<StockRequestView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const picked = branches.find((branch) => branch.branchId === pickedId) ?? branches[0] ?? null;
  const qtyProblem = askQtyProblem(qty);

  const ask = useMutation({
    mutationFn: () =>
      askBranchToSend(api, branchId, {
        fromBranchId: picked!.branchId,
        productId,
        qty: Number(qty),
        note,
      }),
    onSuccess: (request) => {
      setSent(request);
      setAsking(false);
      void queryClient.invalidateQueries({ queryKey: stockRequestKeys.open(branchId) });
    },
    onError: (failure) =>
      setProblem(
        isNetworkError(failure)
          ? NETWORK_ERROR_MESSAGE
          : failure instanceof Error && failure.message
            ? failure.message
            : t(words.askFailed),
      ),
  });

  if (sent) return <Note icon="check-circle" text={askSentText(sent)} tone="ok" />;

  const existing = openAskFor(requests.data, productId);
  if (existing) return <Note icon="clock" text={askedText(existing, unit)} tone="plain" />;

  const offer = shouldOfferStockRequest({
    stockStatus,
    otherBranchesAvailable: branches.map((branch) => branch.available),
    canRequest: canAsk,
  });
  if (!offer || !picked) return null;

  function start(branch: Branch) {
    setPickedId(branch.branchId);
    setQty(String(suggestedAskQty(reorderGap, branch.available)));
    setNote("");
    setProblem(null);
    setAsking(true);
  }

  if (!asking) {
    return (
      <Button label={t(words.askToSend, { branch: picked.name })} onPress={() => start(picked)} />
    );
  }

  return (
    <View style={styles.form}>
      {branches.length > 1 ? (
        <View style={styles.field}>
          <Text style={styles.label}>{t(words.askWhichBranch)}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {branches.map((branch) => (
              <FilterChip
                key={branch.branchId}
                label={branch.name}
                count={branch.available}
                selected={branch.branchId === picked.branchId}
                onPress={() => setPickedId(branch.branchId)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}
      <View style={styles.field}>
        <Text style={styles.label}>{t(words.units)}</Text>
        <TextInput
          value={qty}
          onChangeText={(text) => setQty(text.replace(/[^\d]/g, ""))}
          keyboardType="number-pad"
          style={styles.qty}
          accessibilityLabel={t(words.units)}
          editable={!ask.isPending}
        />
        <Text style={[styles.hint, qtyProblem && qty ? styles.hintProblem : null]}>
          {qtyProblem && qty ? qtyProblem : askQtyHint(picked, Number(qty) || 0, unit)}
        </Text>
      </View>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder={t(words.noteForThemOptional)}
        placeholderTextColor={colors.textMuted}
        maxLength={STOCK_REQUEST_TEXT_MAX}
        multiline
        style={styles.note}
        accessibilityLabel={t(words.noteForThem)}
        editable={!ask.isPending}
      />
      {problem ? <Text style={[styles.hint, styles.hintProblem]}>{problem}</Text> : null}
      <Button
        label={t(words.sendRequestTo, { branch: picked.name })}
        busy={ask.isPending}
        disabled={qtyProblem !== null}
        onPress={() => {
          setProblem(null);
          ask.mutate();
        }}
      />
      <Button
        label={t(words.cancel)}
        variant="text"
        disabled={ask.isPending}
        onPress={() => setAsking(false)}
      />
      <Text style={styles.hint}>{t(words.askExplain)}</Text>
    </View>
  );
}

function Note({
  icon,
  text,
  tone,
}: {
  icon: "check-circle" | "clock";
  text: string;
  tone: "ok" | "plain";
}) {
  const styles = useStyles();
  const { colors, palette } = useTheme();
  const ink = tone === "ok" ? palette.success : colors.textMuted;
  return (
    <View style={styles.done} accessibilityRole="text">
      <Feather name={icon} size={16} color={ink} />
      <Text style={[styles.doneText, { color: ink }]}>{text}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  form: { gap: 12 },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: "600", color: colors.textMuted },
  chips: { gap: 8, paddingVertical: 2 },
  qty: {
    height: 48,
    borderWidth: 1,
    borderColor: palette.field,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.text,
  },
  note: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: palette.field,
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    color: colors.text,
    textAlignVertical: "top",
  },
  hint: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  hintProblem: { color: tones.dangerInk },
  done: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: palette.info,
  },
  doneText: { flex: 1, fontSize: 14, lineHeight: 20 },
}));
