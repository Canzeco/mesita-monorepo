import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Field } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { TwoTapButton } from "@/components/two-tap-button";
import { useSession } from "@/features/auth";
import { businessColors as colors, radius, space } from "@/theme";

import { businessKeys } from "../access/queries";
import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ErrorLine, FreeRow, PlainCard, SettingsRow } from "../components/settings-card";
import { attempt } from "../payments/rules";
import { getTeam, inviteEditor, removeMember, transferOwner, type Team, type TeamMember } from "./api";

// TEAM (web-business components/team/TeamCard, MESITA-3120, 5805, 6031,
// 6301): the owner and the editors, each an initial, name, email and chips;
// the owner (and staff) make an editor the owner, remove one, cancel an
// invite (two taps each, disarmed after five quiet seconds) and invite by
// Google email. A team write reads the team, the frame and the identity
// again, so a handover's new role shows everywhere. The server enforces
// every rule.
// MESITA-6552 (web TeamCard): the grey line under the title says who you are
// here ("You are the owner", "You are an editor", "Mesita staff"), and your
// own row reads "<name> · You" beside its role box.

const TEAM_CODES = new Set(["already_invited", "bad_email", "self", "owner_only", "cannot_remove_owner", "not_an_editor"]);

function Initial({ text }: { text: string }) {
  return (
    <View style={styles.initial}>
      <Text role="label" tone="muted">
        {(text.trim().charAt(0) || "?").toUpperCase()}
      </Text>
    </View>
  );
}

function Person({ m, children }: { m: TeamMember; children?: ReactNode }) {
  const label = m.name ?? m.email ?? "Unnamed";
  return (
    <FreeRow style={styles.person}>
      <View style={styles.personHead}>
        <Initial text={label} />
        <View style={styles.flex}>
          <Text role="label">
            {label}
            {m.me ? (
              <Text role="small" tone="muted">
                {" · You"}
              </Text>
            ) : null}
          </Text>
          {m.email && m.email !== label ? (
            <Text role="small" tone="muted">
              {m.email}
            </Text>
          ) : null}
          <View style={styles.chips}>
            <StatusBox status={{ label: m.role === "owner" ? "Owner" : "Editor", tone: "grey" }} />
            {m.live ? null : <StatusBox status={{ label: "Verification ended", tone: "amber" }} />}
          </View>
        </View>
      </View>
      {children ? <View style={styles.personActions}>{children}</View> : null}
    </FreeRow>
  );
}

function inviteDay(iso: string, lng: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(lng, { day: "numeric", month: "short", year: "numeric" });
}

export function TeamCard({
  placeId,
  t,
  lng,
  onChanged,
  ownerAction,
}: {
  placeId: string;
  t: BusinessT;
  lng: string;
  onChanged?: () => void;
  /** Admin's staff-only Revoke on the owner (MESITA-6301); General has none.
   *  `run` performs it and reads the team again. */
  ownerAction?: (owner: TeamMember, run: (key: string, fn: () => Promise<void>) => Promise<boolean>, busy: string | null) => ReactNode;
})  {
  const { guestId } = useSession();
  const client = useQueryClient();
  const key = ["business", "team", guestId, placeId];
  const read = useQuery({ queryKey: key, queryFn: ({ signal }) => getTeam(placeId, signal) });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState("");

  async function run(k: string, fn: () => Promise<void>): Promise<boolean> {
    setBusy(k);
    setError(null);
    const r = await attempt(fn());
    setBusy(null);
    if (!r.ok) {
      setError((r.code && TEAM_CODES.has(r.code) ? t(`general.teamError_${r.code}`) : null) || r.error);
      return false;
    }
    await read.refetch();
    // A handover changes the role the rest of the side reads.
    void client.invalidateQueries({ queryKey: businessKeys.place(guestId, placeId) });
    void client.invalidateQueries({ queryKey: businessKeys.identity(guestId) });
    onChanged?.();
    return true;
  }

  const team: Team | undefined = read.data;
  const owner = team?.members.find((m) => m.role === "owner") ?? null;
  const editors = team?.members.filter((m) => m.role === "editor") ?? [];
  const manage = team?.manage === true;
  const invite = async () => {
    if (!email.trim() || busy !== null) return;
    if (await run("invite", () => inviteEditor(placeId, email.trim()))) {
      setEmail("");
      setInviting(false);
    }
  };

  return (
    <PlainCard
      title="Team"
      sub={team ? t(team.role === "superadmin" ? "general.teamYouStaff" : team.role === "owner" ? "general.teamYouOwner" : "general.teamYouEditor") : t("general.teamAbout")}
    >
      {read.isPending ? (
        <FreeRow>
          <Skeleton style={styles.personBone} />
          <Skeleton style={styles.personBone} />
        </FreeRow>
      ) : !team ? (
        <FreeRow style={styles.gap}>
          <Text role="small">{t("general.teamLoadFailed")}</Text>
          <Text role="small" tone="muted">
            {read.error instanceof Error ? read.error.message : ""}
          </Text>
          <View style={styles.start}>
            <Pill label="Try again" onPress={() => void read.refetch()} />
          </View>
        </FreeRow>
      ) : (
        <>
          {owner ? (
            <Person m={owner}>{ownerAction ? ownerAction(owner, run, busy) : null}</Person>
          ) : (
            <FreeRow>
              <Text role="small" tone="muted">
                {t("general.teamNobody")}
              </Text>
            </FreeRow>
          )}
          {editors.map((m) => (
            <Person key={m.id} m={m}>
              {manage ? (
                <>
                  <TwoTapButton label="Make owner" busy={busy === `own:${m.id}`} disabled={busy !== null || !m.live} onConfirm={() => void run(`own:${m.id}`, () => transferOwner(placeId, m.id))} />
                  <TwoTapButton label="Remove" danger busy={busy === `rm:${m.id}`} disabled={busy !== null} onConfirm={() => void run(`rm:${m.id}`, () => removeMember(placeId, { managerId: m.id }))} />
                </>
              ) : null}
            </Person>
          ))}
          {team.invites.map((i) => (
            <FreeRow key={i.id} style={styles.person}>
              <View style={styles.personHead}>
                <Initial text={i.email} />
                <View style={styles.flex}>
                  <Text role="label">{i.email}</Text>
                  <Text role="small" tone="muted">
                    {t("general.teamInvited", { date: inviteDay(i.created_at, lng) })}
                  </Text>
                  <View style={styles.chips}>
                    <StatusBox status={{ label: "Invited", tone: "amber" }} />
                  </View>
                </View>
              </View>
              {manage ? (
                <View style={styles.personActions}>
                  <TwoTapButton label="Cancel" danger busy={busy === `inv:${i.id}`} disabled={busy !== null} onConfirm={() => void run(`inv:${i.id}`, () => removeMember(placeId, { inviteId: i.id }))} />
                </View>
              ) : null}
            </FreeRow>
          ))}
          <SettingsRow label="Editors" action={manage && !inviting ? <Pill label="Invite editor" onPress={() => busy === null && setInviting(true)} /> : null}>
            {inviting ? (
              <View style={styles.edit}>
                <Field
                  label="Editor's Google email"
                  value={email}
                  onChangeText={setEmail}
                  autoFocus
                  inputMode="email"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="Their Google email"
                  returnKeyType="send"
                  onSubmitEditing={() => void invite()}
                />
                <View style={styles.buttons}>
                  <Pill primary label={busy === "invite" ? "Inviting…" : "Invite"} onPress={() => void invite()} />
                  <Pill
                    label="Cancel"
                    onPress={() => {
                      if (busy !== null) return;
                      setInviting(false);
                      setEmail("");
                    }}
                  />
                </View>
              </View>
            ) : (
              <Text role="small" tone="muted">
                {editors.length + team.invites.length === 0 ? t("general.teamNoEditors") : t("general.teamEditorsCount", { n: editors.length + team.invites.length })}
              </Text>
            )}
          </SettingsRow>
        </>
      )}
      <ErrorLine row text={error} />
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  edit: { gap: space.sm, marginTop: space.xs },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  start: { flexDirection: "row", marginTop: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  person: { gap: space.md },
  personHead: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  personActions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingLeft: 52 },
  personBone: { height: 56, borderRadius: radius.xl },
  initial: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  gap: { gap: space.sm },
});
