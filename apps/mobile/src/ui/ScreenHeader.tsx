import { Feather } from "@expo/vector-icons";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { authStore } from "../auth";
import { ALL_BRANCHES, useScope } from "../scope";
import { colors, palette } from "../theme";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";
import { headerDate, initialsOf } from "./format";

/** The teal band behind the header on Today, as in the approved mockups (Dec 14). */
export const HERO_GRADIENT = `linear-gradient(135deg, ${palette.gradientStart} 0%, ${palette.gradientEnd} 100%)`;

/** How far Today's first card rises into the teal band. */
export const HERO_OVERLAP = 48;

/**
 * The header on every tab, from the mockups: the tab's title and today's date, the person's
 * initials (which open their account, with Sign out), and the branch scope button. `status` sits
 * to the right of the scope button ("Updated 2 min ago", or "Mark all read" on Alerts).
 *
 * `hero` is Today's teal band: the date above a greeting in white, with room at the bottom for the
 * sales card to rise into it (`HERO_OVERLAP`).
 */
export function ScreenHeader({
  title,
  status,
  hero = false,
}: {
  title: string;
  status?: ReactNode;
  hero?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { me, label, options, scope, setScope, ready } = useScope();
  const [showScope, setShowScope] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const canPick = options.length > 1;

  return (
    <View
      style={[
        styles.header,
        hero && styles.heroHeader,
        { paddingTop: insets.top + 12 },
        hero && { paddingBottom: HERO_OVERLAP + 16 },
      ]}
    >
      <View style={styles.topRow}>
        {hero ? (
          <View style={styles.titles}>
            <Text style={styles.heroDate}>{headerDate(new Date())}</Text>
            <Text style={[styles.title, styles.heroTitle]} accessibilityRole="header">
              {title}
            </Text>
          </View>
        ) : (
          <View style={styles.titles}>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
            <Text style={styles.date}>{headerDate(new Date())}</Text>
          </View>
        )}
        <Pressable
          style={[styles.avatar, hero && styles.heroAvatar]}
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
            style={[styles.scope, hero && styles.heroScope]}
            accessibilityRole="button"
            accessibilityLabel={`Showing ${label}`}
            accessibilityHint={canPick ? "Pick a branch" : undefined}
            disabled={!canPick}
            onPress={() => setShowScope(true)}
          >
            <Feather name="map-pin" size={16} color={hero ? colors.accentInk : colors.accent} />
            <Text style={[styles.scopeText, hero && styles.heroText]} numberOfLines={1}>
              {label}
            </Text>
            {canPick ? (
              <Feather
                name="chevron-down"
                size={16}
                color={hero ? colors.accentInk : colors.textMuted}
              />
            ) : null}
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
              <View style={styles.optionIcon}>
                <Feather
                  name={option.scope === ALL_BRANCHES ? "layers" : "map-pin"}
                  size={18}
                  color={colors.accent}
                />
              </View>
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
    minHeight: 56,
    borderRadius: 14,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  optionSelected: { backgroundColor: palette.accentSoft },
  optionIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: palette.info,
    alignItems: "center",
    justifyContent: "center",
  },
  optionText: { flex: 1, fontSize: 16, color: colors.text },
  optionTextSelected: { fontWeight: "700", color: colors.accent },
  heroHeader: {
    backgroundColor: palette.gradientStart,
    backgroundImage: HERO_GRADIENT,
    borderBottomWidth: 0,
  },
  heroDate: { fontSize: 14, color: colors.accentInk, opacity: 0.85 },
  heroTitle: { color: colors.accentInk, fontSize: 22, marginTop: 2 },
  heroAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.55)",
  },
  heroScope: { borderColor: "rgba(255,255,255,0.45)", backgroundColor: "rgba(255,255,255,0.14)" },
  heroText: { color: colors.accentInk },
  email: { fontSize: 15, color: colors.textMuted, marginTop: -8, marginBottom: 12 },
  note: { fontSize: 14, color: colors.textMuted, lineHeight: 20, marginBottom: 16 },
});
