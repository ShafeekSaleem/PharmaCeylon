import { Feather } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";
import { Linking, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { pushNote } from "../../src/alerts/presentation";
import { api } from "../../src/api";
import {
  notificationKeys,
  type PushPreference,
  pushPreferenceQuery,
  setPreferences,
} from "../../src/api/notifications";
import { authStore } from "../../src/auth";
import { mySessionsQuery, sessionKeys, signOutSessions } from "../../src/api/sessions";
import { otherSessionIds, sessionRows, signOutProblem } from "../../src/profile/sessions";
import {
  LOCK_AFTER_CHOICES,
  securitySettings,
  useSecuritySettings,
} from "../../src/auth/security-settings";
import {
  ALERT_KINDS,
  branchPushChange,
  branchPushOn,
  clockLabel,
  kindChange,
  kindOn,
  lockAfterText,
  lockChoiceLabel,
  QUIET_HOURS,
  quietHoursChoice,
  THEME_OPTIONS,
} from "../../src/profile/settings";
import { CLOSE_TIME_CHOICES, closeTimeLabel } from "../../src/owner/digest";
import { pushDevice } from "../../src/push";
import { ALL_BRANCHES, useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { themeChoice, useThemeChoice } from "../../src/theme-choice";
import { LANGUAGE_NAMES, LANGUAGES, languageChoice, t, useLanguage } from "../../src/i18n";
import { appWords } from "../../src/i18n/app.words";
import { BottomSheet } from "../../src/ui/BottomSheet";
import { Button } from "../../src/ui/Button";
import { useCardStyle, useNow, useWebUrl } from "../../src/ui/bits";
import { initialsOf } from "../../src/ui/format";
import { openPlayStore } from "../../src/update/UpdateGate";

type FeatherName = React.ComponentProps<typeof Feather>["name"];

/**
 * The profile page (Dec 14 mockups), opened from the initials at the top of every tab: the branch
 * shown first, light or dark, which alerts reach this person, the app lock, where they are signed
 * in (phone phase 2), the version, the privacy policy and Sign out.
 */
export default function ProfileScreen() {
  const styles = useStyles();
  const cardStyle = useCardStyle();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { me, branches, label, options, scope, setScope, ready } = useScope();
  const choice = useThemeChoice();
  const language = useLanguage();
  const security = useSecuritySettings();
  const [showScope, setShowScope] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [version] = useState(() => Constants.expoConfig?.version ?? null);
  const privacyUrl = useWebUrl("/privacy/phone-app");

  const prefs = useQuery({ ...pushPreferenceQuery(api), enabled: ready });
  const change = useMutation({
    mutationFn: (next: Partial<PushPreference>) => setPreferences(api, next),
    onMutate: () => setProblem(null),
    onSuccess: (saved) => queryClient.setQueryData(notificationKeys.preferences(), saved),
    onError: () => setProblem("Couldn't save that. Check the connection and try again."),
  });
  // While a change is saving, show it as made.
  const shown: PushPreference | undefined = change.isPending
    ? { ...prefs.data, ...change.variables }
    : prefs.data;
  const pushOn = shown?.pushEnabled !== false;

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.navigate("/");
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={goBack}
          style={styles.back}
        >
          <Feather name="arrow-left" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.headerTitle} accessibilityRole="header">
          Profile and settings
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}>
        <View style={[cardStyle, styles.person]}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initialsOf(me?.fullName)}</Text>
          </View>
          <View style={styles.personText}>
            <Text style={styles.name} numberOfLines={1}>
              {me?.fullName ?? "Your account"}
            </Text>
            {me?.email ? (
              <Text style={styles.muted} numberOfLines={1}>
                {me.email}
              </Text>
            ) : null}
          </View>
        </View>

        <Section title="Branch shown first">
          <Row
            icon="map-pin"
            label={ready ? label : "Loading your branches"}
            hint={options.length > 1 ? "Today and the other tabs open on this" : undefined}
            onPress={options.length > 1 ? () => setShowScope(true) : undefined}
          />
        </Section>

        <Section title="Appearance">
          <View style={styles.segments} accessibilityRole="radiogroup">
            {THEME_OPTIONS.map((option) => {
              const on = option.choice === choice;
              return (
                <Pressable
                  key={option.choice}
                  style={[styles.segment, on && styles.segmentOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => void themeChoice.pick(option.choice)}
                >
                  <Feather
                    name={
                      option.choice === "dark"
                        ? "moon"
                        : option.choice === "light"
                          ? "sun"
                          : "smartphone"
                    }
                    size={16}
                    color={on ? colors.accentInk : colors.textMuted}
                  />
                  <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {choice === "system" ? (
            <Text style={styles.note}>Follows your phone&apos;s light or dark setting.</Text>
          ) : null}
        </Section>

        {/* Phase 4 item 1: English, Sinhala or Tamil. Each is named in itself. */}
        <Section title={t(appWords.languageSection)}>
          <View style={styles.segments} accessibilityRole="radiogroup">
            {LANGUAGES.map((option) => {
              const on = option === language;
              return (
                <Pressable
                  key={option}
                  style={[styles.segment, on && styles.segmentOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={LANGUAGE_NAMES[option]}
                  testID={`language-${option}`}
                  onPress={() => void languageChoice.pick(option)}
                >
                  <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
                    {LANGUAGE_NAMES[option]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {language !== "en" ? <Text style={styles.note}>{t(appWords.languageNote)}</Text> : null}
        </Section>

        <Section title="Alerts">
          {shown ? (
            <>
              <SwitchRow
                icon="bell"
                label="Push alerts on this phone"
                hint={pushNote(pushDevice.lastSetup(), pushOn) ?? undefined}
                value={pushOn}
                disabled={change.isPending}
                onChange={(on) => change.mutate({ pushEnabled: on })}
              />
              {ALERT_KINDS.map((kind) => (
                <SwitchRow
                  key={kind.id}
                  label={kind.label}
                  hint={kind.hint}
                  value={kindOn(shown, kind.switches)}
                  disabled={change.isPending}
                  onChange={(on) => change.mutate(kindChange(kind.switches, on))}
                />
              ))}
              {/* Phase 1: quiet hours. Alerts still arrive, with no sound or buzz. */}
              <Text style={styles.subTitle}>Quiet hours</Text>
              <View style={[styles.segments, styles.segmentsWrap]} accessibilityRole="radiogroup">
                {QUIET_HOURS.map((option) => {
                  const on = quietHoursChoice(shown) === option.id;
                  return (
                    <Pressable
                      key={option.id}
                      style={[styles.segment, styles.segmentHalf, on && styles.segmentOn]}
                      accessibilityRole="radio"
                      accessibilityLabel={`Quiet hours ${option.label}`}
                      accessibilityState={{ selected: on, disabled: change.isPending }}
                      disabled={change.isPending}
                      onPress={() =>
                        change.mutate({ pushQuietFrom: option.from, pushQuietTo: option.to })
                      }
                    >
                      <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.note}>
                {quietHoursChoice(shown) === "custom" && shown.pushQuietFrom && shown.pushQuietTo
                  ? `Quiet from ${clockLabel(shown.pushQuietFrom)} to ${clockLabel(shown.pushQuietTo)}, set on the web. `
                  : ""}
                Alerts still arrive in quiet hours, with no sound or buzz.
              </Text>
              {/* Phase 1: which branches' alerts reach this phone. */}
              {branches.length > 1 ? (
                <>
                  <Text style={styles.subTitle}>Branches</Text>
                  {branches.map((branch) => {
                    const on = branchPushOn(shown, branch.id);
                    const onlyOne =
                      on && branches.filter((other) => branchPushOn(shown, other.id)).length === 1;
                    return (
                      <SwitchRow
                        key={branch.id}
                        label={branch.name}
                        hint={onlyOne ? "Keep at least one branch on" : undefined}
                        value={on}
                        disabled={change.isPending || onlyOne}
                        onChange={(next) =>
                          change.mutate(
                            branchPushChange(
                              shown,
                              branches.map((item) => item.id),
                              branch.id,
                              next,
                            ),
                          )
                        }
                      />
                    );
                  })}
                  <Text style={styles.note}>
                    Alerts for the whole pharmacy, not one branch, always come through.
                  </Text>
                </>
              ) : null}
              <Text style={styles.note}>
                These are the same switches as Settings › Notifications on the web, so they change
                your alerts there too.
              </Text>
            </>
          ) : prefs.isError ? (
            <Text style={styles.note}>Couldn&apos;t load your alert settings.</Text>
          ) : (
            <Text style={styles.note}>Loading your alert settings…</Text>
          )}
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
        </Section>

        {/* Phone plan Phase 3: the two daily summaries, pushed with generic words (D5). */}
        <Section title="Daily summaries">
          {shown ? (
            <>
              <SwitchRow
                icon="sunrise"
                label="Morning summary"
                hint="At 7:30 AM: yesterday against last week, cash at close and what needs you"
                value={shown.phoneMorningSummary !== false}
                disabled={change.isPending || !pushOn}
                onChange={(on) => change.mutate({ phoneMorningSummary: on })}
              />
              <SwitchRow
                icon="sunset"
                label="Day-close summary"
                hint="Today's sales against last week and any cash differences"
                value={shown.phoneCloseSummary !== false}
                disabled={change.isPending || !pushOn}
                onChange={(on) => change.mutate({ phoneCloseSummary: on })}
              />
              {shown.phoneCloseSummary !== false ? (
                <View style={styles.segments} accessibilityRole="radiogroup">
                  {CLOSE_TIME_CHOICES.map((time) => {
                    const on = (shown.phoneCloseSummaryTime ?? "22:00") === time;
                    return (
                      <Pressable
                        key={time}
                        style={[styles.segment, on && styles.segmentOn]}
                        accessibilityRole="radio"
                        accessibilityLabel={`Day-close summary at ${closeTimeLabel(time)}`}
                        accessibilityState={{ selected: on, disabled: change.isPending }}
                        disabled={change.isPending || !pushOn}
                        onPress={() => change.mutate({ phoneCloseSummaryTime: time })}
                      >
                        <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
                          {closeTimeLabel(time)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              <Text style={styles.note}>
                {pushOn
                  ? "The push only says a summary is ready. Open it to see the figures."
                  : "Turn on push alerts to get the summaries."}
              </Text>
            </>
          ) : null}
        </Section>

        <Section title="Security">
          <Row
            icon="lock"
            label={`Locks after ${lockAfterText(security.lockAfterMinutes * 60_000)} in the background`}
            hint="Unlock with your fingerprint, face or PIN"
          />
          {/* Phase 1: a longer lock for someone who switches apps a lot during the day. */}
          <View style={styles.segments} accessibilityRole="radiogroup">
            {LOCK_AFTER_CHOICES.map((minutes) => {
              const on = minutes === security.lockAfterMinutes;
              return (
                <Pressable
                  key={minutes}
                  style={[styles.segment, on && styles.segmentOn]}
                  accessibilityRole="radio"
                  accessibilityLabel={`Lock after ${lockAfterText(minutes * 60_000)}`}
                  accessibilityState={{ selected: on }}
                  onPress={() => void securitySettings.pickLockAfter(minutes)}
                >
                  <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
                    {lockChoiceLabel(minutes)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <SwitchRow
            icon="eye-off"
            label="Hide in recent apps"
            hint="Every screen shows blank in the app switcher, and screenshots are blocked. Work and decisions are always hidden."
            value={security.hideInRecents}
            disabled={false}
            onChange={(on) => void securitySettings.setHideInRecents(on)}
          />
        </Section>

        <SessionsSection ready={ready} />

        <Section title="About">
          <Row icon="info" label={version ? `Version ${version}` : "PharmaCeylon"} />
          <Row
            icon="download"
            label="Check for updates"
            hint="Opens PharmaCeylon in the Play Store"
            onPress={() => void openPlayStore()}
          />
          {privacyUrl ? (
            <Row
              icon="shield"
              label="Privacy policy"
              onPress={() => void Linking.openURL(privacyUrl)}
            />
          ) : null}
        </Section>

        <Pressable
          style={[cardStyle, styles.signOut]}
          accessibilityRole="button"
          onPress={() => setConfirmSignOut(true)}
        >
          <Feather name="log-out" size={20} color={colors.text} />
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </ScrollView>

      <BottomSheet visible={showScope} onClose={() => setShowScope(false)}>
        <Text style={styles.sheetTitle}>Show first</Text>
        {options.map((option) => {
          const selected = option.scope === scope;
          return (
            <Pressable
              key={option.scope}
              style={[styles.option, selected && styles.optionSelected]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => {
                setScope(option.scope);
                setShowScope(false);
              }}
            >
              <Feather
                name={option.scope === ALL_BRANCHES ? "layers" : "map-pin"}
                size={18}
                color={colors.accent}
              />
              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>
                {option.label}
              </Text>
              {selected ? <Feather name="check" size={20} color={colors.accent} /> : null}
            </Pressable>
          );
        })}
      </BottomSheet>

      <BottomSheet visible={confirmSignOut} onClose={() => setConfirmSignOut(false)}>
        <Text style={styles.sheetTitle}>Sign out of PharmaCeylon?</Text>
        <Text style={styles.sheetNote}>
          Signing out removes your sign-in and the saved figures from this phone. You can also sign
          this phone out from Settings on the web back office.
        </Text>
        <View style={styles.sheetButtons}>
          <Button
            label="Sign out"
            busy={signingOut}
            onPress={() => {
              setSigningOut(true);
              void authStore.signOut().finally(() => {
                setSigningOut(false);
                setConfirmSignOut(false);
              });
            }}
          />
          <Button label="Cancel" variant="text" onPress={() => setConfirmSignOut(false)} />
        </View>
      </BottomSheet>
    </View>
  );
}

/** This phone's session, read from its own refresh token; never sent anywhere. */
const currentSessionId = () => authStore.currentSessionId();

/**
 * Phone phase 2: the phones, browsers and counters signed in as this person, as on the web's
 * Password & sign-in page. Every other session has Sign out, and there is "Sign out all others";
 * each asks once more ("Yes, sign out") before anything is sent. This phone is never offered:
 * the page's own Sign out is for that.
 */
function SessionsSection({ ready }: { ready: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const now = useNow();
  // Which sign-out is waiting for its second tap: a session id, or "others".
  const [sure, setSure] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const list = useQuery({ ...mySessionsQuery(api, currentSessionId), enabled: ready });
  const signOut = useMutation({
    mutationFn: (ids: string[]) => signOutSessions(api, ids, currentSessionId),
    onMutate: () => setProblem(null),
    onSuccess: ({ failed }) => setProblem(signOutProblem(failed.length)),
    onError: (error) =>
      setProblem(
        error instanceof Error && error.message
          ? error.message
          : "Couldn't sign that out. Check the connection and try again.",
      ),
    onSettled: () => {
      setSure(null);
      void queryClient.invalidateQueries({ queryKey: sessionKeys.mine() });
    },
  });
  const rows = list.data ? sessionRows(list.data.sessions, list.data.currentId, now) : [];
  const others = otherSessionIds(rows);
  const pendingIds = signOut.isPending ? (signOut.variables ?? []) : [];

  function press(key: string, ids: string[]) {
    if (sure !== key) {
      setProblem(null);
      setSure(key);
      return;
    }
    signOut.mutate(ids);
  }

  return (
    <Section title="Signed in">
      {list.data ? (
        <>
          {rows.map((row) => (
            <View key={row.id} style={styles.row}>
              <View style={styles.rowIcon}>
                <Feather name={row.icon} size={18} color={colors.accent} />
              </View>
              <View style={styles.rowText}>
                <Text style={[styles.rowLabel, row.current && styles.rowLabelStrong]}>
                  {row.title}
                </Text>
                <Text style={styles.rowHint}>{row.detail}</Text>
              </View>
              {row.canSignOut ? (
                <Button
                  label={sure === row.id ? "Yes, sign out" : "Sign out"}
                  variant={sure === row.id ? "outline" : "text"}
                  busy={pendingIds.length === 1 && pendingIds[0] === row.id}
                  disabled={signOut.isPending}
                  onPress={() => press(row.id, [row.id])}
                />
              ) : null}
            </View>
          ))}
          {others.length > 1 ? (
            <Button
              label={
                sure === "others" ? `Yes, sign out ${others.length} sessions` : "Sign out all others"
              }
              variant={sure === "others" ? "outline" : "text"}
              busy={pendingIds.length > 1}
              disabled={signOut.isPending}
              onPress={() => press("others", others)}
            />
          ) : null}
          <Text style={styles.note}>
            {others.length === 0
              ? "Only this phone is signed in as you."
              : "A session signed out here can't renew its sign-in, so it stops within minutes."}
          </Text>
        </>
      ) : list.isError ? (
        <Text style={styles.note}>Couldn&apos;t load where you are signed in.</Text>
      ) : (
        <Text style={styles.note}>Loading where you are signed in…</Text>
      )}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  const cardStyle = useCardStyle();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text>
      <View style={[cardStyle, styles.sectionCard]}>{children}</View>
    </View>
  );
}

function Row({
  icon,
  label,
  hint,
  onPress,
}: {
  icon: FeatherName;
  label: string;
  hint?: string;
  onPress?: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const content = (
    <>
      <View style={styles.rowIcon}>
        <Feather name={icon} size={18} color={colors.accent} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
      </View>
      {onPress ? <Feather name="chevron-right" size={20} color={colors.textMuted} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable style={styles.row} accessibilityRole="button" onPress={onPress}>
      {content}
    </Pressable>
  );
}

function SwitchRow({
  icon,
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  icon?: FeatherName;
  label: string;
  hint?: string;
  value: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      {icon ? (
        <View style={styles.rowIcon}>
          <Feather name={icon} size={18} color={colors.accent} />
        </View>
      ) : null}
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ true: colors.accent }}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 20, fontWeight: "700", color: colors.text },
  body: { padding: 16, gap: 20 },
  person: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 20 },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.accentInk, fontWeight: "700", fontSize: 20 },
  personText: { flex: 1 },
  name: { fontSize: 18, fontWeight: "700", color: colors.text },
  muted: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  section: { gap: 8 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.6,
    color: colors.textMuted,
    marginLeft: 4,
  },
  sectionCard: { paddingVertical: 4, borderRadius: 20 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 8 },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: palette.accentSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1 },
  rowLabel: { fontSize: 16, color: colors.text },
  rowLabelStrong: { fontWeight: "600" },
  rowHint: { fontSize: 13, color: colors.textMuted, marginTop: 2, lineHeight: 18 },
  segments: {
    flexDirection: "row",
    gap: 4,
    padding: 4,
    marginVertical: 8,
    borderRadius: 14,
    backgroundColor: palette.info,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  segmentsWrap: { flexWrap: "wrap" },
  segmentHalf: { flexBasis: "45%" },
  subTitle: { fontSize: 15, fontWeight: "600", color: colors.text, marginTop: 12 },
  segmentOn: { backgroundColor: colors.accent },
  segmentText: { fontSize: 15, fontWeight: "600", color: colors.textMuted },
  segmentTextOn: { color: colors.accentInk },
  note: { fontSize: 13, color: colors.textMuted, lineHeight: 18, marginVertical: 8 },
  problem: { fontSize: 14, color: tones.dangerInk, marginBottom: 8 },
  signOut: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    minHeight: 56,
    borderRadius: 20,
  },
  signOutText: { fontSize: 16, fontWeight: "600", color: colors.text },
  sheetTitle: { fontSize: 20, fontWeight: "700", color: colors.text, marginBottom: 12 },
  sheetNote: { fontSize: 14, color: colors.textMuted, lineHeight: 20, marginBottom: 16 },
  sheetButtons: { gap: 8 },
  option: {
    minHeight: 56,
    borderRadius: 14,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  optionSelected: { backgroundColor: palette.accentSoft },
  optionText: { flex: 1, fontSize: 16, color: colors.text },
  optionTextSelected: { fontWeight: "700", color: colors.accent },
}));
