import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authStore, useAuth } from ".";
import { checkWithPhone, openScreenLockSettings, type PhoneCheckResult } from "./phone-lock";
import { shellWords as words } from "../i18n/shell.words";
import { t } from "../i18n/words";
import { makeStyles, useTheme } from "../theme";
import { Button } from "../ui/Button";
import { Logo } from "../ui/Logo";

/**
 * What the phone's own check said, in the chosen language. `phone-lock.ts` gives its reasons in
 * English; the reason (and, for "failed", whether it was too many tries) picks the phrase.
 */
export function phoneCheckText(result: Extract<PhoneCheckResult, { ok: false }>): string {
  if (result.reason === "noScreenLock") return t(words.noScreenLock);
  if (result.reason === "failed") {
    const lockedOut = result.message.startsWith("Too many tries");
    return t(lockedOut ? words.tooManyTries : words.phoneCheckFailed);
  }
  return result.message;
}

/**
 * "PharmaCeylon is locked": shown at launch and after a minute in the background (D2). The phone
 * draws its own fingerprint, face or PIN prompt; the app only learns whether it passed. At launch
 * it is the `unlock` route; after time away it covers the open tabs (`app/_layout.tsx`), so the
 * work under it is kept.
 */
export function UnlockView() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { firstName } = useAuth();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; noScreenLock: boolean } | null>(null);
  const asked = useRef(false);

  async function unlock() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const result = await checkWithPhone(t(words.unlockPrompt));
    setBusy(false);
    if (result.ok) {
      authStore.unlock();
    } else if (result.reason !== "cancelled") {
      setProblem({
        message: phoneCheckText(result),
        noScreenLock: result.reason === "noScreenLock",
      });
    }
  }

  // Ask once on arrival, so a returning person only has to touch the sensor.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void unlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.top}>
        <Logo size={64} showName={false} />
        <Text style={styles.title} accessibilityRole="header">
          {firstName ? t(words.welcomeBackName, { name: firstName }) : t(words.welcomeBack)}
        </Text>
        <Text style={styles.subtitle}>{t(words.appLocked)}</Text>
      </View>

      <View style={styles.middle}>
        <Pressable
          style={styles.sensor}
          accessibilityRole="button"
          accessibilityLabel={t(words.unlockWithSensor)}
          onPress={() => void unlock()}
          disabled={busy}
        >
          <MaterialCommunityIcons name="fingerprint" size={56} color={colors.accent} />
        </Pressable>
        <Text style={styles.touch}>{t(words.touchToUnlock)}</Text>
        <Text style={styles.hint}>{t(words.fingerprintOrFace)}</Text>

        {problem ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>{problem.message}</Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          {problem?.noScreenLock ? (
            <Button
              label={t(words.openPhoneSettings)}
              variant="outline"
              onPress={() => void openScreenLockSettings()}
            />
          ) : (
            <Button label={t(words.usePhonePin)} variant="outline" onPress={() => void unlock()} />
          )}
        </View>
      </View>

      <Pressable
        style={styles.switch}
        accessibilityRole="button"
        onPress={() => void authStore.signOut()}
      >
        <Text style={styles.switchText}>
          {firstName ? t(words.notName, { name: firstName }) : ""}
          <Text style={styles.link}>{t(words.signInAsSomeoneElse)}</Text>
        </Text>
      </Pressable>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  safe: { flex: 1, backgroundColor: colors.surface, paddingHorizontal: 24 },
  top: { alignItems: "center", marginTop: 56, gap: 8 },
  title: { fontSize: 24, fontWeight: "700", color: colors.text, marginTop: 16 },
  subtitle: { fontSize: 16, color: colors.textMuted },
  middle: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  sensor: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: palette.accentSoft,
    borderWidth: 2,
    borderColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  touch: { fontSize: 17, fontWeight: "600", color: colors.text },
  hint: { fontSize: 14, color: colors.textMuted },
  error: {
    backgroundColor: palette.dangerSoft,
    borderRadius: 12,
    padding: 12,
    marginTop: 16,
    alignSelf: "stretch",
  },
  errorText: { color: palette.danger, fontSize: 14, lineHeight: 20, textAlign: "center" },
  actions: { alignSelf: "stretch", marginTop: 24 },
  switch: { alignItems: "center", paddingVertical: 20 },
  switchText: { fontSize: 15, color: colors.textMuted },
  link: { color: colors.accent, fontWeight: "600" },
}));
