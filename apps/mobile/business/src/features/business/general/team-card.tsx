import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";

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
import { SelectPill } from "../components/select-pill";
import { ROLE_LABEL } from "../access/menu";
import { getTeam, type InviteRole, inviteMember, removeMember, setMemberRole, transferOwner, type Team, type TeamMember } from "./api";

// TEAM (web-business components/team/TeamCard, MESITA-3120, 5805, 6031,
// 6301): the owner and the editors, each an initial, name, email and chips;
// the owner (and staff) remove one or cancel an invite (two taps each,
// disarmed after five quiet seconds) and invite by Google email. Staff alone
// make a member the owner (MESITA-7481), in an alert that says whose access
// ends. A team write reads the team, the frame and the identity again, so a handover's new role shows everywhere. The server enforces
// every rule.
// MESITA-6552 (web TeamCard): the grey line under the title says who you are
// here ("You are the owner", "You are an editor", "Mesita staff"), and your
// own row reads "<name> · You" beside its role box.
// MESITA-6944 (web TeamCard): owners, editors and viewers. The owner picks
// each member's role (Editor or Viewer) on its row; Add member takes several
// emails and one role, and Mesita emails each a join link; an open invite
// shows its role and has Resend.

const TEAM_CODES = new Set([
  "already_invited",
  "bad_email",
  "bad_role",
  "self",
  "owner_only",
  "cannot_remove_owner",
  "cannot_change_owner",
  "member_changed",
  "not_an_editor",
  "in_flight",
]);
const INVITE_ROLES = [
  ["editor", ROLE_LABEL.editor],
  ["viewer", ROLE_LABEL.viewer],
] as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The emails typed in Add member: split on commas, spaces and new lines,
 *  lower-cased, each once. */
function splitEmails(raw: string): string[] {
  return [...new Set(raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

function Initial({ text }: { text: string }) {
  return (
    <View style={styles.initial}>
      <Text role="label" tone="muted">
        {(text.trim().charAt(0) || "?").toUpperCase()}
      </Text>
    </View>
  );
}

function Person({ m, role, children }: { m: TeamMember; role?: ReactNode; children?: ReactNode }) {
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
            {role ?? <StatusBox status={{ label: ROLE_LABEL[m.role], tone: "grey" }} />}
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
  /** Admin's staff-only Revoke on the owner (MESITA-6301), and with it Make
   *  owner (MESITA-7447); General has neither.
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
  const [inviteRole, setInviteRole] = useState<InviteRole>("editor");
  const [notice, setNotice] = useState<string | null>(null);

  async function run(k: string, fn: () => Promise<unknown>): Promise<boolean> {
    setBusy(k);
    setError(null);
    setNotice(null);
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
  const others = team?.members.filter((m) => m.role !== "owner") ?? [];
  const manage = team?.manage === true;
  const errorOf = (r: { code?: string | null; error: string }) => (r.code && TEAM_CODES.has(r.code) ? t(`general.teamError_${r.code}`) : null) || r.error;
  /** One invite per email, one after another; the ones that failed stay in
   *  the field with their reasons. */
  const invite = async () => {
    const list = splitEmails(email);
    if (list.length === 0 || busy !== null) return;
    const bad = list.filter((e) => !EMAIL.test(e));
    if (bad.length > 0) {
      setError(t("general.teamError_bad_emails", { emails: bad.join(", ") }));
      return;
    }
    setBusy("invite");
    setError(null);
    setNotice(null);
    const failed: string[] = [];
    const reasons: string[] = [];
    let quiet = 0;
    for (const e of list) {
      const r = await attempt(inviteMember(placeId, e, inviteRole));
      if (!r.ok) {
        failed.push(e);
        reasons.push(`${e}: ${errorOf(r)}`);
      } else if (r.data !== "sent") quiet += 1;
    }
    setBusy(null);
    setEmail(failed.join(", "));
    if (reasons.length > 0) setError(reasons.join(" · "));
    const sent = list.length - failed.length;
    if (sent > 0) {
      setNotice(quiet > 0 ? t("general.teamInvitesNoEmail", { n: sent }) : t("general.teamInvitesSent", { n: sent }));
      if (failed.length === 0) setInviting(false);
      await read.refetch();
    }
  };
  const askOwner = (m: TeamMember) =>
    Alert.alert(t("general.makeOwnerTitle", { name: m.name ?? m.email ?? "Unnamed" }), t("general.makeOwnerBody"), [
      { text: "Cancel", style: "cancel" },
      { text: "Make owner", style: "destructive", onPress: () => void run(`own:${m.id}`, () => transferOwner(placeId, m.id)) },
    ]);
  const count = others.length + (team?.invites.length ?? 0);
  const n = splitEmails(email).length;

  return (
    <PlainCard
      title="Team"
      sub={
        team
          ? t(
              team.role === "superadmin" ? "general.teamYouStaff"
              : team.role === "owner" ? "general.teamYouOwner"
              : team.role === "viewer" ? "general.teamYouViewer"
              : "general.teamYouEditor",
            )
          : t("general.teamAbout")
      }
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
          {others.map((m) => (
            <Person
              key={m.id}
              m={m}
              role={
                manage ? (
                  <SelectPill
                    label={`${m.name ?? m.email ?? "Member"}'s role`}
                    value={m.role === "viewer" ? "viewer" : "editor"}
                    options={INVITE_ROLES}
                    onPick={(r) => {
                      if (busy === null && r !== m.role) void run(`role:${m.id}`, () => setMemberRole(placeId, m.id, r));
                    }}
                  />
                ) : undefined
              }
            >
              {manage ? (
                <>
                  {ownerAction && team.role === "superadmin" && m.live ? <Pill label={busy === `own:${m.id}` ? "Saving…" : "Make owner"} onPress={() => busy === null && askOwner(m)} /> : null}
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
                    <StatusBox status={{ label: ROLE_LABEL[i.role], tone: "grey" }} />
                    <StatusBox status={{ label: "Invited", tone: "amber" }} />
                  </View>
                </View>
              </View>
              {manage ? (
                <View style={styles.personActions}>
                  <Pill
                    label={busy === `resend:${i.id}` ? "Sending…" : "Resend"}
                    onPress={() => {
                      if (busy !== null) return;
                      void run(`resend:${i.id}`, () => inviteMember(placeId, i.email, i.role, true)).then((done) => {
                        if (done) setNotice(t("general.teamResent", { email: i.email }));
                      });
                    }}
                  />
                  <TwoTapButton label="Cancel" danger busy={busy === `inv:${i.id}`} disabled={busy !== null} onConfirm={() => void run(`inv:${i.id}`, () => removeMember(placeId, { inviteId: i.id }))} />
                </View>
              ) : null}
            </FreeRow>
          ))}
          <SettingsRow label="Members" action={manage && !inviting ? <Pill label="Add member" onPress={() => busy === null && setInviting(true)} /> : null}>
            {inviting ? (
              <View style={styles.edit}>
                <Field
                  label="Their Google emails"
                  value={email}
                  onChangeText={setEmail}
                  autoFocus
                  inputMode="email"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={t("general.teamEmailsPlaceholder")}
                  returnKeyType="send"
                  onSubmitEditing={() => void invite()}
                />
                <View style={styles.roles}>
                  {INVITE_ROLES.map(([r, label]) => (
                    <Pressable
                      key={r}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: inviteRole === r }}
                      onPress={() => setInviteRole(r)}
                      style={[styles.role, inviteRole === r && styles.roleOn]}
                    >
                      <Text role="label">{label}</Text>
                      <Text role="small" tone="muted">
                        {t(`general.teamRole_${r}`)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Text role="small" tone="muted">
                  {t("general.teamLinkDays")}
                </Text>
                <View style={styles.buttons}>
                  <Pill primary label={busy === "invite" ? "Sending…" : n > 1 ? `Send ${n} invites` : "Send invite"} onPress={() => void invite()} />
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
                {count === 0 ? t("general.teamNoEditors") : t("general.teamEditorsCount", { n: count })}
              </Text>
            )}
          </SettingsRow>
        </>
      )}
      {notice ? (
        <FreeRow>
          <View style={styles.notice}>
            <Text role="small">{notice}</Text>
          </View>
        </FreeRow>
      ) : null}
      <ErrorLine row text={error} />
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  edit: { gap: space.sm, marginTop: space.xs },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  roles: { gap: space.sm },
  role: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: space.md, gap: 2 },
  roleOn: { borderColor: colors.ink, borderWidth: 1.5 },
  notice: { backgroundColor: colors.greenTint, borderRadius: radius.xl, padding: space.md },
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
