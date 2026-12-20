import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { Text, View } from "react-native";
import { t } from "../i18n/words";
import { makeStyles, useTheme } from "../theme";
import { SectionTitle, useCardStyle } from "../ui/bits";
import { PressableRow } from "../ui/motion";
import { ownerWords } from "./owner.words";
import type { OwnerTool } from "./tools";

/**
 * Phone app plan, Phase 3: "For owners" on Today, one compact row per owner feature (Dec 15
 * mockups: one card of rows, an icon, a one-line title and one line of details). Hidden when the
 * person has none.
 */
export function OwnerToolsCard({ tools }: { tools: readonly OwnerTool[] }) {
  const card = useCardStyle();
  const styles = useStyles();
  const { colors } = useTheme();
  if (tools.length === 0) return null;
  return (
    <>
      <SectionTitle>{t(ownerWords.forOwners)}</SectionTitle>
      <View style={[card, styles.card]}>
        {tools.map((tool, index) => (
          <PressableRow
            key={tool.id}
            testID={`owner-tool-${tool.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${tool.title}. ${tool.details}`}
            onPress={() => router.push(tool.route)}
            style={[styles.row, index > 0 && styles.divider]}
          >
            <Feather name={tool.icon} size={18} color={colors.accent} />
            <View style={styles.text}>
              <Text style={styles.title} numberOfLines={1}>
                {tool.title}
              </Text>
              <Text style={styles.details} numberOfLines={1}>
                {tool.details}
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.textMuted} />
          </PressableRow>
        ))}
      </View>
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: { paddingVertical: 4, paddingHorizontal: 0 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 56,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  text: { flex: 1 },
  title: { color: colors.text, fontSize: 15, fontWeight: "600" },
  details: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
}));
