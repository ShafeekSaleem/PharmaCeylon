import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { api, myPermissionsQuery, type TenantBranch } from "../api";
import { t } from "../i18n";
import { makeStyles, useTheme } from "../theme";
import { BottomSheet } from "../ui/BottomSheet";
import { ChipRow } from "./NewWorkParts";
import { newMenuFor } from "./new-work";
import { workWords as words } from "./work.words";

/**
 * The "+ New" sheet on Work: what this person may start at the branch (a purchase order, stock
 * sent or asked for, a stocktake). Under "All branches" it first asks which branch.
 */
export function NewWorkMenu({
  visible,
  onClose,
  branches,
  defaultBranchId,
}: {
  visible: boolean;
  onClose: () => void;
  branches: readonly TenantBranch[];
  defaultBranchId: string | null;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const branch =
    branches.find((entry) => entry.id === (pickedId ?? defaultBranchId)) ?? branches[0] ?? null;
  const permissions = useQuery({
    ...myPermissionsQuery(api, branch?.id ?? null),
    enabled: visible && branch !== null,
  });
  const entries = newMenuFor(permissions.data?.keys ?? []);

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <View style={styles.sheet}>
        <Text style={styles.title} accessibilityRole="header">
          {t(words.menuTitle)}
        </Text>
        {branches.length > 1 && branch ? (
          <ChipRow
            options={branches.map((entry) => ({ value: entry.id, label: entry.name }))}
            value={branch.id}
            onChange={setPickedId}
          />
        ) : null}
        {permissions.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : entries.length === 0 ? (
          <Text style={styles.muted}>
            {t(words.menuNone, { branch: branch?.name ?? t(words.thisBranch) })}
          </Text>
        ) : (
          entries.map((entry) => (
            <Pressable
              key={entry.kind}
              accessibilityRole="button"
              accessibilityLabel={`${entry.label}. ${entry.detail}`}
              onPress={() => {
                onClose();
                router.push({
                  pathname: "/new-work",
                  params: { kind: entry.kind, branch: branch!.id },
                });
              }}
              style={styles.row}
            >
              <View style={styles.icon}>
                <Feather name={entry.icon} size={20} color={colors.accent} />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>{entry.label}</Text>
                <Text style={styles.muted}>{entry.detail}</Text>
              </View>
              <Feather name="chevron-right" size={20} color={colors.textMuted} />
            </Pressable>
          ))
        )}
      </View>
    </BottomSheet>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  sheet: { gap: 12 },
  title: { fontSize: 20, fontWeight: "700", color: colors.text },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.accentSoft,
  },
  rowText: { flex: 1, gap: 2 },
  label: { fontSize: 16, fontWeight: "600", color: colors.text },
}));
