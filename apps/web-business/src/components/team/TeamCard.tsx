"use client";

// Team (MESITA-3120; Settings' one box for it since
// MESITA-3157, Pato: "who runs this place is in settings… with a more
// friendly UI. One place can only have one owner, and multiple editors").
// One owner and its editors: an organization's team, the same at every place
// (MESITA-7443), or, for Mesita staff on Admin, one place's (team-api.ts),
// read there and never changed (MESITA-7536). Everyone on the team sees it; the
// owner (and Mesita staff) invite editors by Google email, remove them and
// cancel invites on the organization; staff make a member the owner of a place. Staff
// alone can revoke the owner (business-verification-decide), the door
// Admin's owner list had. The server enforces every rule; this only draws.
//
// Design pass (MESITA-5805): each person is an initial, their name and email,
// then chips for role, You and an ended verification; their actions drop under
// them on a phone so a long email is never cut to make room. A two-tap action
// wears its consequence while armed: Remove and Revoke turn destructive. Make
// owner (staff only) asks in a dialog: everyone else leaves (MESITA-7480). The invite field and
// its Invite button share one row at every width.
//
// MESITA-6031: an armed tap disarms on blur, Escape or after five quiet
// seconds, and Cancel invite asks twice too. A team write refreshes the
// server's render, so the rest of the console reads the new role (a handover
// ends the old team) instead of the one the page loaded with.
//
// MESITA-6301 (Pato's design review, 2026-12-07): General's one card pattern
// (SettingsRows). The editors end in one Editors row ("None yet" or a count)
// whose Invite editor opens the email field on tap. Revoking the owner is a
// staff door and lives on Admin (`revokeOwner`), never on General.
//
// MESITA-6552 (Pato, 2026-12-09: "your role must be displayed in team"): the
// card's grey line says who you are here ("You are the owner", "You are an
// editor", "Mesita staff"), and your own row reads "<name> · You" beside its
// role box.
//
// MESITA-7533 (Pato, 2026-12-20): inviting is one open line over the people,
// and on the Organizations page the title sits outside the card.

import { PlusIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StatusBox, TagBox } from "@/components/place-manage/VoucherBadge";
import { LoadFailed } from "@/components/shell/Page";
import { COL_ACTS, COL_STATE, Module, ROW_LINE, ROW_PAD, ROW_PILL, ROW_PILL_MAIN, ROW_WORD, SettingsCard } from "@/components/place-manage/SettingsRows";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import type { InviteRole, Team, TeamMember } from "@/lib/api/team";
import { teamApi } from "./team-api";
import { decideVerification } from "@/lib/api/verifications";
import { day } from "@/lib/format";
import { initialsOf } from "@/lib/initials";
import { attempt } from "@/lib/attempt";
import { ROLE_LABEL } from "@/lib/roles";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

const ERROR_CODES = new Set([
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
  "already_member",
  "changed",
  "not_member",
]);

const ROW = ROW_LINE;
const ACTIONS = "flex shrink-0 flex-wrap items-center gap-2 pl-14 sm:pl-0";
const QUIET = ROW_WORD;
/** The role dropdown on a member's row: the same height as the row's buttons. */
const ROLE_SELECT = cn(INPUT_BASE, "h-9 w-28 cursor-pointer rounded-lg px-2 text-sm font-medium disabled:opacity-50");
/** An armed two-tap button: the second tap takes access away. */
const ARMED_DANGER = "bg-destructive text-destructive-foreground hover:text-destructive-foreground px-3 hover:opacity-90";

/** How long an armed two-tap button waits for its second tap. */
const ARM_MS = 5000;

const INVITE_ROLES: readonly InviteRole[] = ["editor", "viewer"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The emails typed in the invite field: split on commas, spaces and
 *  new lines, lower-cased, each once. */
function splitEmails(raw: string): string[] {
  return [...new Set(raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

/** A person by their initials (MESITA-7453), dashed until they join. */
function Initial({ name, email, dashed = false }: { name: string | null; email: string | null; dashed?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold", dashed ? "border-border text-muted-foreground border border-dashed" : "bg-muted")}
    >
      {initialsOf(name, email)}
    </span>
  );
}

function Person({ m, role, children, table = false }: { m: TeamMember; role: React.ReactNode; children?: React.ReactNode; /** A module's table (MESITA-7548): role and actions in its columns. */ table?: boolean }) {
  const t = useT();
  const label = m.name ?? m.email ?? t("general.label.unnamed");
  return (
    <li className={ROW}>
      <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-4 max-sm:basis-full">
        <Initial name={m.name} email={m.email} />
        <div className="min-w-0 flex-1">
          <p className="text-[0.9375rem] font-semibold break-words">
            {label}
            {m.me ? <span className="text-muted-foreground font-normal">{" "}{t("general.label.you")}</span> : null}
          </p>
          {m.email && m.email !== label ? <p className="text-muted-foreground break-all">{m.email}</p> : null}
          {m.live ? null : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <StatusBox label={t("general.label.verificationEnded")} color="amber" />
            </div>
          )}
        </div>
      </div>
      {table ? (
        <>
          <span className={COL_STATE}>{role}</span>
          <span className={COL_ACTS}>{children}</span>
        </>
      ) : (
        <div className={ACTIONS}>
          {role}
          {children}
        </div>
      )}
    </li>
  );
}

export function TeamCard({
  placeId,
  organizationId,
  organizationName,
  revokeOwner = false,
  canInvite = true,
}: (({ placeId: string; organizationId?: undefined }) | ({ organizationId: string; placeId?: undefined })) & {
  /** The Organizations page's card: its title sits outside, after this name. */
  organizationName?: string;
  revokeOwner?: boolean;
  /** An organization with no place yet has nowhere to invite anyone to. */
  canInvite?: boolean;
}) {
  const api = useMemo(() => teamApi(placeId !== undefined ? { placeId } : { organizationId }), [placeId, organizationId]);
  const { change, makeOwner } = api;
  const t = useT();
  const router = useRouter();
  const { language } = useLanguage();
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emails, setEmails] = useState("");
  const [inviteRole, setInviteRole] = useState<InviteRole>("editor");
  const [inviting, setInviting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  /** Who staff are about to make the owner. */
  const [heir, setHeir] = useState<TeamMember | null>(null);

  const load = useCallback(async () => {
    const r = await attempt(api.load());
    if (r.ok) setTeam(r.data);
    else setError(r.error);
  }, [api]);

  useEffect(() => {
    let live = true;
    attempt(api.load()).then((r) => {
      if (!live) return;
      if (r.ok) setTeam(r.data);
      else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [api]);

  const errorText = (r: { error?: string; code?: string | null }) =>
    (r.code && ERROR_CODES.has(r.code) ? t(`general.teamError_${r.code}`) : null) || r.error || t("general.label.somethingWentWrong");

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string; code?: string | null }>) {
    setBusy(key);
    setError(null);
    setNotice(null);
    const r = await attempt(fn());
    setBusy(null);
    setConfirm(null);
    if (!r.ok) {
      setError(errorText(r));
      return false;
    }
    await load();
    // The console's role (nav, other cards) is a server render: read it again.
    router.refresh();
    return true;
  }

  /** One invite per email, one after another; the ones that
   *  failed stay in the field with their reasons. */
  async function sendInvites() {
    const list = splitEmails(emails);
    if (!change) return;
    const bad = list.filter((e) => !EMAIL.test(e));
    if (list.length === 0) return;
    if (bad.length > 0) {
      setError(t("general.teamError_bad_emails", { emails: bad.join(", ") }));
      return;
    }
    setBusy("invite");
    setError(null);
    setNotice(null);
    const failed: string[] = [];
    const reasons: string[] = [];
    let skipped = 0;
    for (const email of list) {
      const r = await attempt(change.invite(email, inviteRole));
      if (!r.ok) {
        failed.push(email);
        reasons.push(`${email}: ${errorText(r)}`);
      } else if (r.data.emailed !== "sent") skipped += 1;
    }
    setBusy(null);
    setEmails(failed.join(", "));
    if (reasons.length > 0) setError(reasons.join(" · "));
    const sent = list.length - failed.length;
    if (sent > 0) {
      setNotice(skipped > 0 ? t("general.teamInvitesNoEmail", { n: sent }) : t("general.teamInvitesSent", { n: sent }));
      await load();
    }
  }

  // An armed tap never waits forever: Escape or five quiet seconds disarm it.
  useEffect(() => {
    if (confirm === null) return;
    const timer = window.setTimeout(() => setConfirm(null), ARM_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirm(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [confirm]);

  /** Leaving an armed button disarms it. */
  const disarm = (key: string) => () => setConfirm((c) => (c === key ? null : c));

  /** Two taps for anything that takes one person's access away. */
  const twoTap = (key: string, fn: () => Promise<{ ok: boolean; error?: string; code?: string | null }>) =>
    confirm === key ? void run(key, fn) : setConfirm(key);

  // A place has no `change`: its team is its organization's (MESITA-7536).
  const manage = change !== undefined && (team?.role === "owner" || team?.role === "superadmin");
  const staff = team?.role === "superadmin";
  const owner = team?.members.find((m) => m.role === "owner") ?? null;
  const others = team?.members.filter((m) => m.role !== "owner") ?? [];
  const you =
    team?.role === "superadmin" ? "general.teamYouStaff"
    : team?.role === "owner" ? "general.teamYouOwner"
    : team?.role === "viewer" ? "general.teamYouViewer"
    : "general.teamYouEditor";

  // One open line over the people (MESITA-7533, Pato: "what about the
  // invitations"): the emails, the role they get and Invite. It was a Members
  // row that opened on Add member.
  const typed = splitEmails(emails).length;
  const invite = !manage ? null : !canInvite ? (
    <p className="text-muted-foreground mx-1 text-sm">{t("organization.addPlaceFirst")}</p>
  ) : (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void sendInvites();
      }}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          inputMode="email"
          autoComplete="off"
          value={emails}
          onChange={(e) => setEmails(e.target.value)}
          placeholder={t("general.teamEmailsPlaceholder")}
          aria-label={t("general.label.theirGoogleEmails")}
          // 16 px on a phone, so iOS does not zoom into the field.
          className={cn(INPUT_BASE, "bg-card h-11 w-auto min-w-0 flex-[1_1_14rem] px-4 text-base sm:text-sm")}
        />
        <select
          aria-label={t("general.label.role")}
          value={inviteRole}
          onChange={(e) => setInviteRole(e.target.value as InviteRole)}
          className={cn(INPUT_BASE, "bg-card h-11 w-32 shrink-0 cursor-pointer px-3 text-base sm:text-sm")}
        >
          {INVITE_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <button type="submit" disabled={busy !== null || typed === 0} className={cn(ROW_PILL_MAIN, "h-11 px-5")}>
          {busy === "invite" ? t("common.label.sending") : typed > 1 ? t("general.label.sendInvites", { number: typed }) : t("general.label.sendInvite")}
        </button>
      </div>
      <p className="text-muted-foreground mx-1 text-sm">
        {t(`general.teamRole_${inviteRole}`)} {t("general.teamLinkDays")}
      </p>
    </form>
  );

  const table = organizationName !== undefined;
  const rows = (
    <>
        {team === null && !error
          ? [0, 1].map((i) => (
              <li key={i} className="flex min-h-16 items-center gap-3 px-4 py-3 sm:px-6" aria-busy="true">
                <div className="bg-muted size-9 shrink-0 animate-pulse rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <div className="bg-muted h-3.5 w-40 max-w-full animate-pulse rounded" />
                  <div className="bg-muted h-3 w-24 animate-pulse rounded" />
                </div>
              </li>
            ))
          : null}
        {/* The read failed: the shell's LoadFailed, inline, with the
            server's words; Try again reads the team again in place, so a
            draft elsewhere on the page survives (MESITA-5946). */}
        {team === null && error ? (
          <li className="px-4 py-4 sm:px-6">
            <LoadFailed
              inline
              title={t("general.teamLoadFailed")}
              message={error}
              onRetry={() => {
                setError(null);
                void load();
              }}
            />
          </li>
        ) : null}
        {team && !owner ? <li className="text-muted-foreground px-4 py-3 text-sm sm:px-6">{t("general.teamNobody")}</li> : null}
        {owner ? (
          <Person table={table} m={owner} role={<TagBox strong>{ROLE_LABEL.owner}</TagBox>}>
            {staff && revokeOwner ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => twoTap(`revoke:${owner.id}`, () => decideVerification({ managerId: owner.id, decision: "revoke" }))}
                onBlur={disarm(`revoke:${owner.id}`)}
                className={cn(QUIET, confirm === `revoke:${owner.id}` && ARMED_DANGER)}
              >
                {confirm === `revoke:${owner.id}` ? t("general.label.tapToConfirm") : t("general.label.revoke")}
              </button>
            ) : null}
          </Person>
        ) : null}
        {others.map((m) => {
          const name = m.name ?? m.email ?? "member";
          return (
            <Person
              table={table}
              key={m.id}
              m={m}
              role={
                manage && change ? (
                  <select
                    aria-label={t("general.label.sRole", { name })}
                    value={m.role}
                    disabled={busy !== null}
                    onChange={(e) => void run(`role:${m.id}`, () => change.setRole(m.id, e.target.value as InviteRole))}
                    className={ROLE_SELECT}
                  >
                    {INVITE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <TagBox strong>{ROLE_LABEL[m.role]}</TagBox>
                )
              }
            >
              {staff && makeOwner ? (
                <button type="button" disabled={busy !== null || !m.live} onClick={() => setHeir(m)} className={QUIET}>
                  {t("general.label.makeOwner")}
                </button>
              ) : null}
              {manage && change ? (
                <button
                  type="button"
                  aria-label={t("general.label.remove", { name })}
                  disabled={busy !== null}
                  onClick={() => twoTap(`rm:${m.id}`, () => change.remove(m.id))}
                  onBlur={disarm(`rm:${m.id}`)}
                  className={cn(QUIET, confirm === `rm:${m.id}` && ARMED_DANGER)}
                >
                  {confirm === `rm:${m.id}` ? t("general.label.tapToConfirm") : t("general.label.remove2")}
                </button>
              ) : null}
            </Person>
          );
        })}
        {team?.invites.map((i) => (
          <li key={i.id} className={ROW}>
            <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-4 max-sm:basis-full">
              <Initial name={null} email={i.email} dashed />
              <div className="min-w-0 flex-1">
                <p className="text-[0.9375rem] font-semibold break-all">{i.email}</p>
                <p className="text-muted-foreground">{t("general.teamInvited", { date: day(i.created_at, undefined, language) })}</p>
              </div>
            </div>
            {table ? <span className={COL_STATE}><TagBox strong>{ROLE_LABEL[i.role]}</TagBox></span> : null}
            <div className={table ? COL_ACTS : ACTIONS}>
              {table ? null : <TagBox strong>{ROLE_LABEL[i.role]}</TagBox>}
              {table ? null : <StatusBox label={t("general.label.invited")} color="amber" />}
              {manage && change ? (
                <>
                  <button
                    type="button"
                    aria-label={t("general.label.sendTheInviteToAgain", { email: i.email })}
                    disabled={busy !== null}
                    onClick={async () => {
                      if (await run(`resend:${i.id}`, () => change.invite(i.email, i.role, true))) {
                        setNotice(t("general.teamResent", { email: i.email }));
                      }
                    }}
                    className={QUIET}
                  >
                    {busy === `resend:${i.id}` ? t("common.label.sending") : t("general.label.resend")}
                  </button>
                  <button
                    type="button"
                    aria-label={t("general.label.cancelTheInviteFor", { email: i.email })}
                    disabled={busy !== null}
                    onClick={() => twoTap(`inv:${i.id}`, () => change.cancelInvite(i.id))}
                    onBlur={disarm(`inv:${i.id}`)}
                    className={cn(QUIET, confirm === `inv:${i.id}` && ARMED_DANGER)}
                  >
                    {confirm === `inv:${i.id}` ? t("general.label.tapToConfirm") : t("common.label.cancel")}
                  </button>
                </>
              ) : null}
            </div>
          </li>
        ))}
        {team && notice ? (
          <li className={ROW_PAD}>
            <p role="status" className="bg-status-green text-status-green-foreground rounded-xl px-4 py-3 text-sm">
              {notice}
            </p>
          </li>
        ) : null}
        {team && error ? (
          <li className={ROW_PAD}>
            <p role="alert" className={ERROR_BOX_CLASS}>
              {error}
            </p>
          </li>
        ) : null}
    </>
  );

  return (
    <>
    {table ? (
      // The organization's page (MESITA-7548): a module. Invite, its one
      // button, opens the line inside it.
      <Module
        title={t("general.label.team")}
        count={team ? team.members.length + team.invites.length : null}
        right={
          !manage || !canInvite ? null : inviting ? (
            <button type="button" onClick={() => setInviting(false)} className={ROW_PILL}>
              {t("common.label.cancel")}
            </button>
          ) : (
            <button type="button" onClick={() => setInviting(true)} className={ROW_PILL_MAIN}>
              <PlusIcon size={14} weight="bold" aria-hidden />
              {t("organization.label.invite")}
            </button>
          )
        }
        open={invite && (inviting || !canInvite) ? <div className="px-4 py-4 sm:px-6">{invite}</div> : null}
        heads={[t("organization.label.person"), "", t("organization.label.role")]}
      >
        <ul className="divide-hairline divide-y">{rows}</ul>
      </Module>
    ) : (
    <SettingsCard
      title={t("general.label.team")}
      sub={team ? t(you) : t("general.teamAbout")}
      lead={invite}
    >
      {rows}
    </SettingsCard>
    )}
      <ConfirmDialog
        open={makeOwner !== undefined && heir !== null}
        danger
        title={t("general.makeOwnerTitle", { name: heir?.name ?? heir?.email ?? t("general.label.unnamed") })}
        body={t("general.makeOwnerBody")}
        confirmLabel={t("general.label.makeOwner")}
        busy={busy !== null}
        onConfirm={() => {
          if (heir && makeOwner) void run(`own:${heir.id}`, () => makeOwner(heir.id)).then(() => setHeir(null));
        }}
        onCancel={() => setHeir(null)}
      />
    </>
  );
}
