import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { api } from "../../src/api";
import {
  CUSTOMER_SEARCH_TAKE,
  customerLoyaltyQuery,
  customerSearchQuery,
  loyaltyLedgerQuery,
  type CustomerHit,
} from "../../src/api/loyalty";
import { t } from "../../src/i18n";
import {
  customerSearchHint,
  customerSearchOf,
  expiringLine,
  ledgerDetails,
  ledgerKindWord,
  maskPhone,
  memberSinceLine,
  membershipNote,
  progressLine,
  progressPercent,
  signedPoints,
  spendLine,
  tierPointsLine,
} from "../../src/owner/loyalty";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { ownerLookupWords } from "../../src/owner/ownerLookup.words";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { Footnote, LoadProblem, Pill, useCardStyle, WebLink } from "../../src/ui/bits";
import { animateNextLayout, EnterRow, PressableRow } from "../../src/ui/motion";

/**
 * Phone plan Phase 4 item 5: look up a member's points by phone or name. Read only: signing
 * up, adjusting and spending points (with the SMS code) stay at the counter (D6). Uses the
 * counter's customer search and the customer page's loyalty reads, so it shows what
 * `customers.view` and `loyalty.view` allow. Not kept for offline.
 */
export default function LoyaltyLookupScreen() {
  const styles = useStyles();
  const card = useCardStyle();
  const { colors } = useTheme();
  const { branchId, label } = useScope();
  const [typed, setTyped] = useState("");
  const [sent, setSent] = useState<string>("");
  // `undefined` until a row is tapped: a search with one customer opens that customer.
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const search = customerSearchOf(sent);
  const hits = useQuery({
    ...customerSearchQuery(api, branchId, search ?? { by: "name", text: "" }),
    enabled: search !== null,
  });
  const hint = customerSearchHint(customerSearchOf(typed), typed);
  const shown =
    open !== undefined ? open : hits.data && hits.data.length === 1 ? hits.data[0]!.id : null;

  return (
    <OwnerFrame title={t(ownerWords.toolLoyaltyTitle)} reference={label} testID="owner-loyalty">
      <View style={styles.search}>
        <Feather name="search" size={18} color={colors.textMuted} />
        <TextInput
          value={typed}
          onChangeText={setTyped}
          placeholder={t(ownerLookupWords.loyaltySearchPlaceholder)}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t(ownerLookupWords.loyaltySearchPlaceholder)}
          autoCorrect={false}
          autoCapitalize="words"
          returnKeyType="search"
          onSubmitEditing={() => {
            setOpen(undefined);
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
              setOpen(undefined);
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
              : t(ownerLookupWords.loyaltySearchProblem)
          }
          onRetry={() => void hits.refetch()}
        />
      ) : hits.data.length === 0 ? (
        <Text style={styles.muted}>
          {t(
            search.by === "phone"
              ? ownerLookupWords.loyaltyNoPhoneHits
              : ownerLookupWords.loyaltyNoNameHits,
          )}
        </Text>
      ) : (
        <>
          {hits.data.length >= CUSTOMER_SEARCH_TAKE ? (
            <Text style={styles.muted}>
              {t(ownerLookupWords.loyaltyShowingFirst, { count: hits.data.length })}
            </Text>
          ) : null}
          <View style={[card, styles.list]}>
            {hits.data.map((hit, index) => (
              <EnterRow key={hit.id} index={index}>
                <CustomerRow
                  hit={hit}
                  first={index === 0}
                  open={shown === hit.id}
                  onToggle={() => {
                    animateNextLayout();
                    setOpen(shown === hit.id ? null : hit.id);
                  }}
                />
              </EnterRow>
            ))}
          </View>
        </>
      )}

      <Footnote text={t(ownerLookupWords.loyaltyFootnote)} />
    </OwnerFrame>
  );
}

function CustomerRow({
  hit,
  first,
  open,
  onToggle,
}: {
  hit: CustomerHit;
  first: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const phone = maskPhone(hit.phone);
  const ending = (hit.phone ?? "").replace(/\D/g, "").slice(-3);
  return (
    <View style={!first && styles.divider}>
      <PressableRow
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={
          phone
            ? t(ownerLookupWords.loyaltyPhoneEnding, { name: hit.fullName, digits: ending })
            : hit.fullName
        }
        onPress={onToggle}
        style={styles.row}
      >
        <Feather name="user" size={18} color={colors.textMuted} />
        <View style={styles.grow}>
          <Text style={styles.name} numberOfLines={1}>
            {hit.fullName}
          </Text>
          <Text style={styles.details} numberOfLines={1}>
            {phone ?? t(ownerLookupWords.loyaltyNoPhone)}
          </Text>
        </View>
        <Feather name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.textMuted} />
      </PressableRow>
      {open ? <Membership customerId={hit.id} /> : null}
    </View>
  );
}

function Membership({ customerId }: { customerId: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { branchId } = useScope();
  const loyalty = useQuery(customerLoyaltyQuery(api, branchId, customerId));
  if (loyalty.isPending) return <ActivityIndicator color={colors.accent} style={styles.pad} />;
  if (loyalty.error) {
    return (
      <View style={styles.pad}>
        <LoadProblem
          message={
            loyalty.error instanceof Error && loyalty.error.message
              ? loyalty.error.message
              : t(ownerLookupWords.loyaltyLoadProblem)
          }
          onRetry={() => void loyalty.refetch()}
        />
      </View>
    );
  }
  const note = membershipNote(loyalty.data);
  const member = loyalty.data.member;
  if (!member) {
    return (
      <View style={styles.pad}>
        <Text style={styles.muted}>{note}</Text>
      </View>
    );
  }
  const active = member.status === "active";
  const expiring = active ? expiringLine(member) : null;
  const progress = progressLine(member);
  const percent = progressPercent(member);
  return (
    <View style={styles.pad}>
      {note ? <Text style={styles.muted}>{note}</Text> : null}
      <View style={styles.memberCard}>
        <View style={styles.tierRow}>
          <Feather name="award" size={18} color={colors.accent} />
          <Text style={styles.tier}>{tierPointsLine(member)}</Text>
        </View>
        {expiring ? <Pill tone="warn" icon="clock" text={expiring} /> : null}
        {progress ? <Text style={styles.line}>{progress}</Text> : null}
        {percent !== null ? (
          <View
            style={styles.track}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: percent }}
          >
            <View style={[styles.fill, { width: `${percent}%`, backgroundColor: colors.accent }]} />
          </View>
        ) : null}
        {active ? <Text style={styles.details}>{spendLine(member)}</Text> : null}
        <Text style={styles.details}>{memberSinceLine(member)}</Text>
      </View>
      <RecentPoints customerId={customerId} />
    </View>
  );
}

function RecentPoints({ customerId }: { customerId: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { branchId } = useScope();
  const ledger = useQuery(loyaltyLedgerQuery(api, branchId, customerId));
  return (
    <View style={styles.recent}>
      <Text style={styles.heading}>{t(ownerLookupWords.loyaltyRecentPoints)}</Text>
      {ledger.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : ledger.error ? (
        <LoadProblem
          message={t(ownerLookupWords.loyaltyHistoryProblem)}
          onRetry={() => void ledger.refetch()}
        />
      ) : ledger.data.items.length === 0 ? (
        <Text style={styles.muted}>{t(ownerLookupWords.loyaltyNoPointsYet)}</Text>
      ) : (
        <>
          {ledger.data.items.map((item) => (
            <View key={item.id} style={styles.ledgerRow}>
              <View style={styles.grow}>
                <Text style={styles.line} numberOfLines={1}>
                  {ledgerKindWord(item.kind)}
                </Text>
                <Text style={styles.details} numberOfLines={1}>
                  {ledgerDetails(item)}
                </Text>
              </View>
              <Text style={[styles.points, item.points < 0 && styles.minus]}>
                {signedPoints(item.points)}
              </Text>
            </View>
          ))}
          {ledger.data.total > ledger.data.items.length ? (
            <>
              <Text style={styles.muted}>
                {t(ownerLookupWords.loyaltyNewestOf, {
                  shown: ledger.data.items.length,
                  total: ledger.data.total,
                })}
              </Text>
              <WebLink
                path={`/customers/${encodeURIComponent(customerId)}`}
                label={t(ownerLookupWords.loyaltyHistoryWebLink)}
              />
            </>
          ) : null}
        </>
      )}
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
  pad: { paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
  memberCard: {
    gap: 6,
    padding: 12,
    borderRadius: 12,
    backgroundColor: palette.accentSoft,
  },
  tierRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tier: { flex: 1, fontSize: 15, fontWeight: "700", color: colors.text },
  line: { fontSize: 14, color: colors.text, lineHeight: 20 },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  fill: { height: 8, borderRadius: 4 },
  recent: { gap: 6, marginTop: 4 },
  heading: { fontSize: 14, fontWeight: "700", color: colors.text },
  ledgerRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  points: { fontSize: 14, fontWeight: "600", color: colors.text },
  minus: { color: colors.textMuted },
}));
