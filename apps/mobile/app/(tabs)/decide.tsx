import { Feather } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, connection, isNetworkError, myPermissionsQuery, useConnection } from "../../src/api";
import { decideWords as words } from "../../src/approvals/decide.words";
import { decidedStore } from "../../src/approvals/decided";
import { DecisionDetails } from "../../src/approvals/DecisionDetails";
import { RejectSheet, SendBackSheet } from "../../src/approvals/DecisionSheets";
import {
  createApprovalIds,
  isDecisionKind,
  KIND_WORDS,
  type LoadedDecision,
  loadDecision,
  NoLongerWaitingError,
  type DecisionTarget,
} from "../../src/approvals/decisions";
import {
  decisionErrorMessage,
  mayApproveOwn,
  shouldReload,
} from "../../src/approvals/presentation";
import { checkWithPhone } from "../../src/auth/phone-lock";
import { t } from "../../src/i18n";
import { useBlockScreenshots } from "../../src/privacy/screen-capture";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { Button } from "../../src/ui/Button";
import { useCardStyle, LoadProblem, useNow } from "../../src/ui/bits";
import { buzz } from "../../src/ui/haptics";

/** One approval id per document version for the life of the app, as on the web. */
const approvalIdFor = createApprovalIds(randomUUID);

type Outcome = { kind: "approved" | "rejected" | "sent back"; message: string };

function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * One decision (M2 #398 Phase 3), opened from Work or an alert: the document read fresh
 * from its module, Approve after the phone's own check (D2), and Reject with a reason. Both need
 * a connection, and the server checks permission, self-approval and staleness again.
 */
export default function DecideScreen() {
  // Approval screens show amounts and names; keep them out of screenshots (Phase 4).
  useBlockScreenshots("decide");
  const params = useLocalSearchParams<{ kind: string; id: string; branch: string; who?: string }>();
  const kind = param(params.kind);
  const target: DecisionTarget | null = isDecisionKind(kind)
    ? { kind, entityId: param(params.id), branchId: param(params.branch) }
    : null;

  if (!target || !target.entityId || !target.branchId) {
    return (
      <Frame title={t(words.approvalTitle)}>
        <LoadProblem message={t(words.linkIncomplete)} onRetry={goBack} />
      </Frame>
    );
  }
  return (
    <Decision
      key={`${target.kind}:${target.entityId}`}
      target={target}
      who={param(params.who) || null}
    />
  );
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/daily-work");
}

function Decision({ target, who }: { target: DecisionTarget; who: string | null }) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const queryClient = useQueryClient();
  const { me } = useScope();
  const now = useNow();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const kindWords = KIND_WORDS[target.kind];

  const decision = useQuery({
    queryKey: ["decision", target.kind, target.entityId, target.branchId],
    queryFn: ({ signal }) => loadDecision({ client: api, approvalIdFor }, target, signal),
    // A decision is always read fresh; nothing is kept for offline beyond this screen.
    gcTime: 0,
    retry: (count, error) => !(error instanceof NoLongerWaitingError) && count < 1,
    enabled: outcome === null,
  });
  const permissions = useQuery(myPermissionsQuery(api, target.branchId));

  const data = decision.data;
  // Phase 0: Approve and Reject turn off as soon as the phone knows it can't reach the server,
  // not only after a read fails.
  const unreachable = useConnection(connection) === "offline";
  const offline = unreachable || isNetworkError(decision.error);
  const ownBlocked =
    data !== undefined &&
    (data.selfBlocked === true ||
      !mayApproveOwn(me?.id, data.raisedBy.id, permissions.data?.canSelfApprove ?? false));

  function decided(next: Outcome, loaded: LoadedDecision) {
    decidedStore.add({
      entityId: loaded.entityId,
      kind: loaded.kind,
      subject: loaded.subject,
      outcome: next.kind,
    });
    setOutcome(next);
    setProblem(null);
    // A short buzz once the server has taken the decision (Dec 16, option 3).
    buzz(next.kind === "approved" ? "approved" : "rejected");
    void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    void queryClient.invalidateQueries({ queryKey: ["today"] });
  }

  function failed(error: unknown) {
    setProblem(decisionErrorMessage(error));
    if (shouldReload(error) || error instanceof NoLongerWaitingError) void decision.refetch();
  }

  const approve = useMutation({
    mutationFn: (loaded: LoadedDecision) => loaded.approve(),
    onSuccess: (message, loaded) => decided({ kind: "approved", message }, loaded),
    onError: failed,
  });
  const reject = useMutation({
    mutationFn: ({ loaded, reason }: { loaded: LoadedDecision; reason: string | null }) =>
      loaded.reject(reason),
    onSuccess: (message, { loaded }) => {
      setRejecting(false);
      decided({ kind: "rejected", message }, loaded);
    },
    onError: (error) => {
      setRejecting(false);
      failed(error);
    },
  });

  const sendBack = useMutation({
    mutationFn: ({ loaded, question }: { loaded: LoadedDecision; question: string }) => {
      if (!loaded.sendBack) throw new Error(t(words.cantSendBack));
      return loaded.sendBack(question);
    },
    onSuccess: (message, { loaded }) => {
      setSendingBack(false);
      decided({ kind: "sent back", message }, loaded);
    },
    onError: (error) => {
      setSendingBack(false);
      failed(error);
    },
  });

  async function onApprove(loaded: LoadedDecision) {
    setProblem(null);
    setChecking(true);
    // One quick look first, so a lost connection shows before the fingerprint, not after it.
    if (!(await connection.check())) {
      setChecking(false);
      return;
    }
    const check = await checkWithPhone(t(words.approveCheck, { subject: loaded.subject }));
    setChecking(false);
    if (!check.ok) {
      if (check.reason !== "cancelled") setProblem(check.message);
      return;
    }
    approve.mutate(loaded);
  }

  const busy = checking || approve.isPending || reject.isPending || sendBack.isPending;
  const title = data?.reference ?? kindWords.label;

  return (
    <Frame
      title={kindWords.label}
      reference={data?.reference ?? null}
      footer={
        outcome ? (
          <Button label={t(words.backToWork)} onPress={goBack} />
        ) : data && (data.canReject || (!ownBlocked && !data.waitsOnWeb)) ? (
          <Footer
            data={data}
            offline={offline}
            ownBlocked={ownBlocked}
            busy={busy}
            approving={checking || approve.isPending}
            onApprove={() => void onApprove(data)}
            onReject={() => {
              setProblem(null);
              setRejecting(true);
            }}
            onSendBack={() => {
              setProblem(null);
              setSendingBack(true);
            }}
          />
        ) : null
      }
    >
      {outcome ? <StatusBanner outcome={outcome} /> : null}
      {offline ? (
        <View style={styles.offline}>
          <Feather name="wifi-off" size={18} color={tones.warnInk} />
          <Text style={styles.offlineText}>{t(words.offlineBanner)}</Text>
        </View>
      ) : null}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}

      {decision.isPending && !outcome ? (
        <ActivityIndicator color={colors.accent} style={styles.loading} />
      ) : !data ? (
        outcome ? null : decision.error instanceof NoLongerWaitingError ? (
          <View style={[cardStyle, styles.card]}>
            <Text style={styles.body}>{decision.error.message}</Text>
            <Button label={t(words.backToWork)} variant="outline" onPress={goBack} />
          </View>
        ) : (
          <LoadProblem
            message={offline ? t(words.offlineOpen) : decisionErrorMessage(decision.error)}
            onRetry={() => void decision.refetch()}
          />
        )
      ) : (
        <DecisionDetails
          data={data}
          who={who}
          now={now}
          title={title}
          ownBlocked={ownBlocked}
          decided={outcome !== null}
        />
      )}

      <RejectSheet
        visible={rejecting}
        data={data ?? null}
        who={data?.raisedBy.name ?? who}
        busy={reject.isPending}
        offline={offline}
        onClose={() => setRejecting(false)}
        onReject={(reason) => {
          if (!data) return;
          // The sheet stays open with the reason in it if the connection is gone.
          void connection.check().then((reachable) => {
            if (reachable) reject.mutate({ loaded: data, reason });
          });
        }}
      />

      <SendBackSheet
        visible={sendingBack}
        data={data ?? null}
        who={data?.raisedBy.name ?? who}
        busy={sendBack.isPending}
        offline={offline}
        onClose={() => setSendingBack(false)}
        onSendBack={(question) => {
          if (!data) return;
          // Same as Reject: the question stays in the sheet if the connection is gone.
          void connection.check().then((reachable) => {
            if (reachable) sendBack.mutate({ loaded: data, question });
          });
        }}
      />
    </Frame>
  );
}

function Frame({
  title,
  reference = null,
  footer = null,
  children,
}: {
  title: string;
  reference?: string | null;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(words.back)}
          onPress={goBack}
          style={styles.back}
        >
          <Feather name="arrow-left" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle} accessibilityRole="header">
            {title}
          </Text>
          {reference ? <Text style={styles.reference}>{reference}</Text> : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View>
      ) : null}
    </View>
  );
}

function StatusBanner({ outcome }: { outcome: Outcome }) {
  const styles = useStyles();
  const { colors, palette, tones } = useTheme();
  const approved = outcome.kind === "approved";
  const sentBack = outcome.kind === "sent back";
  const ink = approved ? palette.success : sentBack ? colors.text : tones.dangerInk;
  return (
    <View
      style={[
        styles.banner,
        approved ? styles.bannerOk : sentBack ? styles.bannerSentBack : styles.bannerNo,
      ]}
    >
      <Feather
        name={approved ? "check-circle" : sentBack ? "corner-up-left" : "x-circle"}
        size={20}
        color={ink}
      />
      <Text style={[styles.bannerText, { color: ink }]}>{outcome.message}</Text>
    </View>
  );
}

function Footer({
  data,
  offline,
  ownBlocked,
  busy,
  approving,
  onApprove,
  onReject,
  onSendBack,
}: {
  data: LoadedDecision;
  offline: boolean;
  ownBlocked: boolean;
  busy: boolean;
  approving: boolean;
  onApprove: () => void;
  onReject: () => void;
  onSendBack: () => void;
}) {
  const styles = useStyles();
  // Send back follows the same rules as Approve: not on your own when you may not approve it.
  const canSendBack = Boolean(data.sendBack) && !ownBlocked && !data.waitsOnWeb;
  return (
    <View style={styles.footerRow}>
      {canSendBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: offline || busy }}
          disabled={offline || busy}
          onPress={onSendBack}
          style={[styles.rejectButton, (offline || busy) && styles.dim]}
        >
          <Text style={styles.sendBackText}>{t(words.sendBack)}</Text>
        </Pressable>
      ) : null}
      {data.canReject ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: offline || busy }}
          disabled={offline || busy}
          onPress={onReject}
          style={[styles.rejectButton, (offline || busy) && styles.dim]}
        >
          <Text style={styles.rejectText}>{t(words.reject)}</Text>
        </Pressable>
      ) : null}
      {ownBlocked || data.waitsOnWeb ? null : (
        <View style={styles.approveWrap}>
          <Button
            label={t(words.approve)}
            busy={approving}
            disabled={offline || busy}
            onPress={onApprove}
          />
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingBottom: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  headerTitles: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 8 },
  headerTitle: { fontSize: 20, fontWeight: "700", color: colors.text },
  reference: { fontFamily: "monospace", fontSize: 14, color: colors.textMuted },
  content: { padding: 16, gap: 12 },
  loading: { marginTop: 48 },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: tones.warnBg,
    borderColor: tones.warnLine,
  },
  offlineText: { flex: 1, fontSize: 14, color: tones.warnInk, lineHeight: 20 },
  problem: {
    fontSize: 14,
    lineHeight: 20,
    color: tones.dangerInk,
    backgroundColor: tones.dangerBg,
    borderColor: tones.dangerLine,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  bannerOk: { backgroundColor: palette.successSoft, borderColor: palette.successLine },
  bannerNo: { backgroundColor: tones.dangerBg, borderColor: tones.dangerLine },
  bannerSentBack: { backgroundColor: colors.surface, borderColor: colors.line },
  bannerText: { flex: 1, fontSize: 15, fontWeight: "600", lineHeight: 21 },
  card: { gap: 6, marginTop: 0 },
  body: { fontSize: 15, color: colors.text, lineHeight: 22 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  footerRow: { flexDirection: "row", gap: 12 },
  approveWrap: { flex: 1 },
  rejectButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  rejectText: { fontSize: 16, fontWeight: "600", color: palette.danger },
  sendBackText: { fontSize: 16, fontWeight: "600", color: colors.text },
  dim: { opacity: 0.5 },
}));
