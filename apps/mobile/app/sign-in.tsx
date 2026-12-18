import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authApi, authStore, useAuth } from "../src/auth";
import { isOfflineError } from "../src/auth/auth-store";
import { checkWithPhone, openScreenLockSettings } from "../src/auth/phone-lock";
import { makeStyles, useTheme } from "../src/theme";
import { BottomSheet } from "../src/ui/BottomSheet";
import { Button } from "../src/ui/Button";
import { Logo } from "../src/ui/Logo";

const OFFLINE_MESSAGE = "Can't reach PharmaCeylon. Check the phone's connection and try again.";

/** Sign in with the web back office's email and password, then turn on the phone lock (D2). */
export default function SignInScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { status, notice } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState<"email" | "password" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const canSubmit = email.trim().length > 0 && password.length > 0 && !busy;

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    authStore.clearNotice();
    try {
      await authStore.signIn(email, password);
      setPassword("");
    } catch (caught) {
      setError(
        isOfflineError(caught)
          ? OFFLINE_MESSAGE
          : caught instanceof Error && caught.message
            ? caught.message
            : "Sign in didn't work. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const message = error ?? notice;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Logo />
          <Text style={styles.title} accessibilityRole="header">
            Sign in
          </Text>
          <Text style={styles.lead}>Use the same email and password as the web back office.</Text>

          {message ? (
            <View style={styles.error} accessibilityLiveRegion="polite">
              <Text style={styles.errorText}>{message}</Text>
            </View>
          ) : null}

          <Text style={styles.label}>Email</Text>
          <TextInput
            style={[styles.input, focused === "email" && styles.inputFocused]}
            value={email}
            onChangeText={setEmail}
            onFocus={() => setFocused("email")}
            onBlur={() => setFocused(null)}
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
            returnKeyType="next"
            accessibilityLabel="Email"
            editable={!busy}
          />

          <Text style={styles.label}>Password</Text>
          <View
            style={[
              styles.input,
              styles.passwordRow,
              focused === "password" && styles.inputFocused,
            ]}
          >
            <TextInput
              style={styles.passwordInput}
              value={password}
              onChangeText={setPassword}
              onFocus={() => setFocused("password")}
              onBlur={() => setFocused(null)}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              accessibilityLabel="Password"
              editable={!busy}
            />
            <Pressable
              onPress={() => setShowPassword((shown) => !shown)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? "Hide password" : "Show password"}
              hitSlop={8}
            >
              <Feather name={showPassword ? "eye-off" : "eye"} size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <Pressable
            style={styles.forgot}
            accessibilityRole="button"
            onPress={() => setResetOpen(true)}
            disabled={busy}
          >
            <Text style={styles.link}>Forgot password?</Text>
          </Pressable>

          <View style={styles.submit}>
            <Button
              label="Sign in"
              testID="sign-in-submit"
              onPress={() => void submit()}
              busy={busy}
              disabled={!canSubmit}
            />
          </View>

          <View style={styles.info}>
            <Feather name="info" size={18} color={colors.textMuted} />
            <Text style={styles.infoText}>
              Selling, dispensing and stock moves stay on the counter app at each branch.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <LockSetupSheet visible={status === "needsLockSetup"} />
      <ResetPasswordSheet
        visible={resetOpen && status === "signedOut"}
        initialEmail={email}
        onClose={() => setResetOpen(false)}
      />
    </SafeAreaView>
  );
}

/**
 * "Forgot password?" (Dec 14 review): the API emails a reset link, so this works whether or not
 * the build knows the web address. The link itself opens the web back office's reset page.
 */
function ResetPasswordSheet({
  visible,
  initialEmail,
  onClose,
}: {
  visible: boolean;
  initialEmail: string;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setEmail(initialEmail);
      setSent(false);
      setProblem(null);
    }
  }

  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  async function send() {
    if (!looksLikeEmail || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await authApi.requestPasswordReset(email);
      setSent(true);
    } catch (caught) {
      setProblem(
        isOfflineError(caught)
          ? OFFLINE_MESSAGE
          : caught instanceof Error && caught.message
            ? caught.message
            : "That didn't work. Try again in a minute.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet visible={visible} onClose={busy ? undefined : onClose}>
      <View style={styles.sheetIcon}>
        <Feather name={sent ? "mail" : "key"} size={32} color={colors.accent} />
      </View>
      <Text style={styles.sheetTitle}>{sent ? "Check your email" : "Reset your password"}</Text>
      {sent ? (
        <Text style={styles.sheetBody} accessibilityLiveRegion="polite">
          If {email.trim()} has a PharmaCeylon account, a link to set a new password is on its way.
          Open it on this phone or a computer, then sign in here with the new password.
        </Text>
      ) : (
        <>
          <Text style={styles.sheetBody}>
            We&apos;ll email you a link to set a new password. It works for the web back office and
            this app.
          </Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={() => void send()}
            accessibilityLabel="Email for the reset link"
            editable={!busy}
          />
        </>
      )}
      {problem ? (
        <View style={[styles.error, styles.sheetError]} accessibilityLiveRegion="polite">
          <Text style={styles.errorText}>{problem}</Text>
        </View>
      ) : null}
      <View style={[styles.sheetActions, styles.sheetActionsGap]}>
        {sent ? (
          <Button label="Back to sign in" onPress={onClose} />
        ) : (
          <>
            <Button
              label="Send reset link"
              onPress={() => void send()}
              busy={busy}
              disabled={!looksLikeEmail}
            />
            <Button label="Cancel" variant="text" onPress={onClose} disabled={busy} />
          </>
        )}
      </View>
    </BottomSheet>
  );
}

/** "Lock the app with your phone": the step after every sign-in, and after a restart before it. */
function LockSetupSheet({ visible }: { visible: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; noScreenLock: boolean } | null>(null);

  async function turnOn() {
    setBusy(true);
    setProblem(null);
    const result = await checkWithPhone("Turn on the PharmaCeylon lock");
    if (result.ok) {
      await authStore.turnOnPhoneLock();
    } else if (result.reason !== "cancelled") {
      setProblem({ message: result.message, noScreenLock: result.reason === "noScreenLock" });
    }
    setBusy(false);
  }

  return (
    <BottomSheet visible={visible}>
      <View style={styles.sheetIcon}>
        <MaterialCommunityIcons name="fingerprint" size={36} color={colors.accent} />
      </View>
      <Text style={styles.sheetTitle}>Lock the app with your phone</Text>
      <Text style={styles.sheetBody}>
        PharmaCeylon asks for your fingerprint, face or phone PIN when it opens and before every
        approval.
      </Text>
      {problem ? (
        <View style={styles.error} accessibilityLiveRegion="polite">
          <Text style={styles.errorText}>{problem.message}</Text>
        </View>
      ) : null}
      <View style={styles.sheetActions}>
        {problem?.noScreenLock ? (
          <Button
            label="Open phone settings"
            variant="outline"
            onPress={() => void openScreenLockSettings()}
          />
        ) : null}
        <Button label="Turn on and continue" onPress={() => void turnOn()} busy={busy} />
        <Button label="Sign out" variant="text" onPress={() => void authStore.signOut()} />
      </View>
    </BottomSheet>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  safe: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 32, paddingBottom: 24 },
  title: { fontSize: 28, fontWeight: "700", color: colors.text, marginTop: 40 },
  lead: { fontSize: 16, color: colors.textMuted, marginTop: 8, marginBottom: 24, lineHeight: 22 },
  label: { fontSize: 14, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 12 },
  input: {
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.field,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  inputFocused: { borderWidth: 2, borderColor: colors.accent, paddingHorizontal: 13 },
  passwordRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  passwordInput: { flex: 1, fontSize: 16, color: colors.text, minHeight: 48 },
  forgot: { alignSelf: "flex-end", marginTop: 12, minHeight: 32, justifyContent: "center" },
  link: { color: colors.accent, fontSize: 15, fontWeight: "600" },
  submit: { marginTop: 24 },
  info: {
    marginTop: "auto",
    flexDirection: "row",
    gap: 10,
    backgroundColor: palette.info,
    borderRadius: 12,
    padding: 14,
    alignItems: "flex-start",
  },
  infoText: { flex: 1, fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  error: {
    backgroundColor: palette.dangerSoft,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  errorText: { color: palette.danger, fontSize: 14, lineHeight: 20 },
  sheetIcon: {
    alignSelf: "center",
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: palette.accentSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  sheetTitle: { fontSize: 22, fontWeight: "700", color: colors.text, textAlign: "center" },
  sheetBody: {
    fontSize: 15,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 16,
  },
  sheetActions: { gap: 12 },
  sheetActionsGap: { marginTop: 16 },
  sheetError: { marginTop: 12 },
}));
