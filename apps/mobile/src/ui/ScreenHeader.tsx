import { Feather } from "@expo/vector-icons";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { authStore } from "../auth";
import { useScope } from "../scope";
import { colors, palette } from "../theme";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";
import { headerDate, initialsOf } from "./format";

/**
 * The header on every tab, from the mockups: the tab's title and today's date, the person's
 * initials (which open their account, with Sign out), and the branch scope button. `status` sits
 * to the right of the scope button ("Updated 2 min ago", or "Mark all read" on Alerts).
 */
export function ScreenHeader({ title, status }: { title: string; status?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { me, label, options, scope, setScope, ready } = useScope();
  const [showScope, setShowScope] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const canPick = options.length > 1;

  return (
    <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
      <View style={styles.topRow}>
        <View style={styles.titles}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.date}>{headerDate(new Date())}</Text>
        </View>
        <Pressable
          style={styles.avatar}
          accessibilityRole="button"
          accessibilityLabel="Your account"
          onPress={() => setShowAccount(true)}
        >
          <Text style={styles.avatarText}>{initialsOf(me?.fullName)}</Text>
        </Pressable>
      </View>

      <View style={styles.scopeRow}>
        {ready ? (
          <Pressable
            style={styles.scope}
            accessibilityRole="button"
            accessibilityLabel={`Showing ${label}`}
            accessibilityHint={canPick ? "Pick a branch" : undefined}
            disabled={!canPick}
            onPress={() => setShowScope(true)}
          >
            <Feather name="map-pin" size={16} color={colors.accent} />
            <Text style={styles.scopeText} numberOfLines={1}>
              {label}
            </Text>
            {canPick ? <Feather name="chevron-down" size={16} color={colors.textMuted} /> : null}
          </Pressable>
        ) : null}
        {status ? <View style={styles.status}>{status}</View> : null}
      </View>

      <BottomSheet visible={showScope} onClose={() => setShowScope(false)}>
        <Text style={styles.sheetTitle}>Show</Text>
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
              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>
                {option.label}
              </Text>
              {selected ? <Feather name="check" size={20} color={colors.accent} /> : null}
            </Pressable>
          );
        })}
      </BottomSheet>

      <BottomSheet visible={showAccount} onClose={() => setShowAccount(false)}>
        <Text style={styles.sheetTitle}>{me?.fullName ?? "Your account"}</Text>
        {me?.email ? <Text style={styles.email}>{me.email}</Text> : null}
        <Text style={styles.note}>
          Signing out removes your sign-in from this phone. You can also sign this phone out from
          Settings on the web back office.
        </Text>
        <Button
          label="Sign out"
          variant="outline"
          busy={signingOut}
          onPress={() => {
            setSigningOut(true);
            void authStore.signOut().finally(() => {
              setSigningOut(false);
              setShowAccount(false);
            });
          }}
        />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 12,
  },
  topRow: { flexDirection: "row", alignItems: "center" },
  titles: { flex: 1 },
  title: { fontSize: 24, fontWeight: "700", color: colors.text },
  date: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.accentInk, fontWeight: "700", fontSize: 15 },
  scopeRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  status: { marginLeft: "auto", flexShrink: 0 },
  scope: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.field,
  },
  scopeText: { fontSize: 14, fontWeight: "600", color: colors.text, flexShrink: 1 },
  sheetTitle: { fontSize: 20, fontWeight: "700", color: colors.text, marginBottom: 12 },
  option: {
    minHeight: 52,
    borderRadius: 12,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  optionSelected: { backgroundColor: palette.accentSoft },
  optionText: { fontSize: 16, color: colors.text },
  optionTextSelected: { fontWeight: "700", color: colors.accent },
  email: { fontSize: 15, color: colors.textMuted, marginTop: -8, marginBottom: 12 },
  note: { fontSize: 14, color: colors.textMuted, lineHeight: 20, marginBottom: 16 },
});
