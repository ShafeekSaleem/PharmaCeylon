import { Feather } from "@expo/vector-icons";
import type { OwnerTeamBranch, OwnerTeamMember } from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { api, connection, useConnection } from "../../src/api";
import { signOutEverywhere, teamQuery } from "../../src/api/team";
import { t } from "../../src/i18n";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { counterLine, invitationLine, memberLine, signOutQuestion } from "../../src/owner/team";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { BottomSheet } from "../../src/ui/BottomSheet";
import { Button } from "../../src/ui/Button";
import { LoadProblem, SectionTitle, useCardStyle, WebLink } from "../../src/ui/bits";
import { buzz } from "../../src/ui/haptics";

type Picked = { member: OwnerTeamMember; branchId: string };

/**
 * Phone plan Phase 3 item 3: who is signed in at each counter now, the team at each branch and
 * staff invited but not joined. "Sign out" is the web's "Sign out everywhere": it ends every
 * browser, phone and counter sign-in of that person, after one more question. Inviting people and
 * changing roles stay on the web's Users page.
 */
export default function TeamScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { branchId, label } = useScope();
  const team = useQuery(teamQuery(api, branchId));
  const offline = useConnection(connection) === "offline";
  const [picked, setPicked] = useState<Picked | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const signOut = useMutation({
    mutationFn: (target: Picked) => signOutEverywhere(api, target.member.userId, target.branchId),
    onSuccess: (_result, target) => {
      buzz("approved");
      setPicked(null);
      setDone(t(ownerWords.teamSignedOut, { name: target.member.name }));
      void queryClient.invalidateQueries({ queryKey: ["owner", "team"] });
    },
  });

  return (
    <OwnerFrame
      title={t(ownerWords.toolTeamTitle)}
      reference={label}
      refreshing={team.isRefetching}
      onRefresh={() => void team.refetch()}
      testID="owner-team"
    >
      {done ? <Text style={styles.done}>{done}</Text> : null}
      {team.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : team.error ? (
        <LoadProblem
          message={
            team.error instanceof Error && team.error.message
              ? team.error.message
              : t(ownerWords.teamLoadProblem)
          }
          onRetry={() => void team.refetch()}
        />
      ) : team.data.branches.length === 0 ? (
        <Text style={styles.muted}>{t(ownerWords.teamCantSee)}</Text>
      ) : (
        <>
          {team.data.branches.map((branch) => (
            <BranchTeam
              key={branch.branchId}
              branch={branch}
              showName={team.data.branches.length > 1}
              onSignOut={(member) => {
                setDone(null);
                signOut.reset();
                setPicked({ member, branchId: branch.branchId });
              }}
            />
          ))}
          <WebLink path="/users" label={t(ownerWords.teamWebLink)} />
        </>
      )}

      <BottomSheet visible={picked !== null} onClose={() => setPicked(null)}>
        {picked ? (
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{signOutQuestion(picked.member)}</Text>
            {signOut.error ? (
              <Text style={styles.problem}>
                {signOut.error instanceof Error && signOut.error.message
                  ? signOut.error.message
                  : t(ownerWords.teamSignOutProblem)}
              </Text>
            ) : null}
            <Button
              label={t(ownerWords.teamYesSignOut)}
              busy={signOut.isPending}
              disabled={offline}
              onPress={() => signOut.mutate(picked)}
            />
            <Button label={t(ownerWords.cancel)} variant="outline" onPress={() => setPicked(null)} />
          </View>
        ) : null}
      </BottomSheet>
    </OwnerFrame>
  );
}

function BranchTeam({
  branch,
  showName,
  onSignOut,
}: {
  branch: OwnerTeamBranch;
  showName: boolean;
  onSignOut: (member: OwnerTeamMember) => void;
}) {
  const styles = useStyles();
  const card = useCardStyle();
  const { colors } = useTheme();
  return (
    <View style={styles.branch}>
      {showName ? <SectionTitle>{branch.name}</SectionTitle> : null}
      {branch.counters.length > 0 ? (
        <View style={[card, styles.list]}>
          {branch.counters.map((counter, index) => (
            <View key={counter.counterId} style={[styles.row, index > 0 && styles.divider]}>
              <Feather
                name="monitor"
                size={18}
                color={counter.people.length ? colors.accent : colors.textMuted}
              />
              <View style={styles.grow}>
                <Text style={styles.name}>{counter.counterName}</Text>
                <Text style={styles.details}>{counterLine(counter)}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
      <View style={[card, styles.list]}>
        {branch.members.map((member, index) => (
          <View key={member.userId} style={[styles.row, index > 0 && styles.divider]}>
            <Feather
              name="user"
              size={18}
              color={member.atCounter ? colors.accent : colors.textMuted}
            />
            <View style={styles.grow}>
              <Text style={styles.name} numberOfLines={1}>
                {member.name}
              </Text>
              <Text style={styles.details}>{memberLine(member)}</Text>
            </View>
            {member.canSignOut && (member.devices > 0 || member.atCounter) ? (
              <Button
                label={t(ownerWords.teamSignOut)}
                variant="text"
                testID={`team-sign-out-${member.userId}`}
                onPress={() => onSignOut(member)}
              />
            ) : null}
          </View>
        ))}
      </View>
      {branch.invitations.length > 0 ? (
        <View style={[card, styles.list]}>
          <Text style={[styles.details, styles.listTitle]}>{t(ownerWords.teamInvitedNotJoined)}</Text>
          {branch.invitations.map((invite) => (
            <View key={invite.id} style={[styles.row, styles.divider]}>
              <Feather name="mail" size={18} color={colors.textMuted} />
              <View style={styles.grow}>
                <Text style={styles.name}>{invite.name}</Text>
                <Text style={styles.details}>{invitationLine(invite)}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, tones }) => ({
  branch: { gap: 12 },
  list: { paddingVertical: 4, paddingHorizontal: 0 },
  listTitle: { paddingHorizontal: 16, paddingTop: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 56,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  grow: { flex: 1 },
  name: { fontSize: 15, fontWeight: "600", color: colors.text },
  details: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  done: { fontSize: 14, color: colors.text, fontWeight: "600" },
  sheet: { gap: 12, padding: 4 },
  sheetTitle: { fontSize: 17, fontWeight: "600", color: colors.text, lineHeight: 24 },
  problem: { fontSize: 14, color: tones.dangerInk },
}));
