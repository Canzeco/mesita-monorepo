"use client";

// Team (MESITA-3120; Settings' one box for it since
// MESITA-3157, Pato: "who runs this place is in settings… with a more
// friendly UI. One place can only have one owner, and multiple editors").
// One owner and its editors: an organization's team, the same at every place
// (MESITA-7443), or, for Mesita staff on Admin, one place's (team-api.ts). Everyone on
// the team sees it; the owner (and Mesita staff) invite editors by Google
// email, remove them, cancel invites and hand the place to an editor. Staff
// alone can revoke the owner (business-verification-decide), the door
// Admin's owner list had. The server enforces every rule; this only draws.
//
// Design pass (MESITA-5805): each person is an initial, their name and email,
// then chips for role, You and an ended verification; their actions drop under
// them on a phone so a long email is never cut to make room. A two-tap action
// wears its consequence while armed: Remove and Revoke turn destructive, Make
// owner turns the near-black of the owner's main action. The invite field and
// its Invite button share one row at every width.
//
// MESITA-6031: an armed tap disarms on blur, Escape or after five quiet
// seconds, and Cancel invite asks twice too. A team write refreshes the
// server's render, so the rest of the console reads the new role (a handover
// leaves the old owner an editor) instead of the one the page loaded with.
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

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StatusBox, TagBox } from "@/components/place-manage/VoucherBadge";
import { LoadFailed } from "@/components/shell/Page";
import { ROW_ACTION_CLASS, ROW_PAD, SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { Button } from "@/components/ui/config";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import type { InviteRole, Team, TeamMember } from "@/lib/api/team";
import { teamApi } from "./team-api";
import { decideVerification } from "@/lib/api/verifications";
import { day } from "@/lib/format";
import { attempt } from "@/lib/attempt";
import { ROLE_LABEL } from "@/lib/roles";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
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
  "already_member",
  "changed",
  "not_member",
]);

// Dense rows (MESITA-7453).
const ROW = "flex flex-col gap-3 px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:px-6";
const ACTIONS = "flex shrink-0 flex-wrap items-center gap-2 pl-13 sm:pl-0";
const QUIET = cn(
  "border-border hover:bg-muted inline-flex h-8 shrink-0 items-center justify-center rounded-lg border px-3 text-[0.8125rem] font-medium transition-colors disabled:opacity-50",
  FOCUS_RING_CLASS,
);
/** The role dropdown on a member's row: the same height as the row's buttons. */
const ROLE_SELECT = cn(INPUT_BASE, "h-8 w-28 cursor-pointer rounded-lg px-2 text-[0.8125rem] font-medium disabled:opacity-50");
/** An armed two-tap button: the second tap takes access away. */
const ARMED_DANGER = "border-destructive bg-destructive text-destructive-foreground hover:bg-destructive hover:opacity-90";
/** An armed two-tap button: the second tap hands the place over. */
const ARMED_MAIN = "border-action-business bg-action-business text-action-business-foreground hover:bg-action-business hover:opacity-90";

/** How long an armed two-tap button waits for its second tap. */
const ARM_MS = 5000;

const INVITE_ROLES: readonly InviteRole[] = ["editor", "viewer"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The emails typed in the Add member field: split on commas, spaces and
 *  new lines, lower-cased, each once. */
function splitEmails(raw: string): string[] {
  return [...new Set(raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

/** A person's initial in a grey disc, the place every row's face sits. */
function Initial({ text, dashed = false }: { text: string; dashed?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold uppercase",
        dashed ? "border-border text-muted-foreground border border-dashed" : "bg-muted text-muted-foreground",
      )}
    >
      {text.trim().charAt(0) || "?"}
    </span>
  );
}

function Person({ m, role, children }: { m: TeamMember; role: React.ReactNode; children?: React.ReactNode }) {
  const t = useT();
  const label = m.name ?? m.email ?? t("general.label.unnamed");
  return (
    <li className={ROW}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Initial text={label} />
        <div className="min-w-0 flex-1">
          <p className="font-medium break-words">
            {label}
            {m.me ? <span className="text-muted-foreground font-normal">{" "}{t("general.label.you")}</span> : null}
          </p>
          {m.email && m.email !== label ? <p className="text-muted-foreground break-all">{m.email}</p> : null}
          {m.partly ? <p className="text-muted-foreground">{t("organization.somePlaces", m.partly)}</p> : null}
          {m.live ? null : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <StatusBox label={t("general.label.verificationEnded")} color="amber" />
            </div>
          )}
        </div>
      </div>
      <div className={ACTIONS}>
        {role}
        {children}
      </div>
    </li>
  );
}

export function TeamCard({
  placeId,
  organizationId,
  revokeOwner = false,
  canInvite = true,
  selling = 0,
}: (({ placeId: string; organizationId?: undefined }) | ({ organizationId: string; placeId?: undefined })) & {
  revokeOwner?: boolean;
  /** An organization with no place yet has nowhere to invite anyone to. */
  canInvite?: boolean;
  /** How many of an organization's places sell credit: a handover pauses them. */
  selling?: number;
}) {
  const api = useMemo(() => teamApi(placeId !== undefined ? { placeId } : { organizationId }), [placeId, organizationId]);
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

  /** Add member: one invite per email, one after another; the ones that
   *  failed stay in the field with their reasons. */
  async function sendInvites() {
    const list = splitEmails(emails);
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
      const r = await attempt(api.invite(email, inviteRole));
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
      if (failed.length === 0) setInviting(false);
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

  /** Two taps for anything that takes access away or hands the place over. */
  const twoTap = (key: string, fn: () => Promise<{ ok: boolean; error?: string; code?: string | null }>) =>
    confirm === key ? void run(key, fn) : setConfirm(key);

  const { makeOwner, handOver } = api;
  const manage = team?.role === "owner" || team?.role === "superadmin";
  const staff = team?.role === "superadmin";
  const owner = team?.members.find((m) => m.role === "owner") ?? null;
  // Staff give an organization away at once, except their own: that one is
  // offered like any owner's.
  const atOnce = staff && !owner?.me;
  const others = team?.members.filter((m) => m.role !== "owner") ?? [];
  const you =
    team?.role === "superadmin" ? "general.teamYouStaff"
    : team?.role === "owner" ? "general.teamYouOwner"
    : team?.role === "viewer" ? "general.teamYouViewer"
    : "general.teamYouEditor";

  return (
    <SettingsCard title={t("general.label.team")} sub={team ? t(you) : t("general.teamAbout")}>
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
          <Person m={owner} role={<TagBox strong>{ROLE_LABEL.owner}</TagBox>}>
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
              key={m.id}
              m={m}
              role={
                manage ? (
                  <select
                    aria-label={t("general.label.sRole", { name })}
                    value={m.role}
                    disabled={busy !== null}
                    onChange={(e) => void run(`role:${m.id}`, () => api.setRole(m.id, e.target.value as InviteRole))}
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
              {manage ? (
                <>
                  {m.partly ? (
                    <button type="button" disabled={busy !== null} onClick={() => void run(`all:${m.id}`, () => api.setRole(m.id, m.role as InviteRole))} className={QUIET}>
                      {t("organization.label.giveEveryPlace")}
                    </button>
                  ) : null}
                  {makeOwner ? (
                    <button
                      type="button"
                      disabled={busy !== null || !m.live}
                      onClick={() => twoTap(`own:${m.id}`, () => makeOwner(m.id))}
                      onBlur={disarm(`own:${m.id}`)}
                      className={cn(QUIET, confirm === `own:${m.id}` && ARMED_MAIN)}
                    >
                      {confirm === `own:${m.id}` ? t("general.label.tapToConfirm") : t("general.label.makeOwner")}
                    </button>
                  ) : null}
                  {handOver ? (
                    <button type="button" disabled={busy !== null || !m.live} onClick={() => setHeir(m)} className={QUIET}>
                      {t("general.label.makeOwner")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={t("general.label.remove", { name })}
                    disabled={busy !== null}
                    onClick={() => twoTap(`rm:${m.id}`, () => api.remove(m.id))}
                    onBlur={disarm(`rm:${m.id}`)}
                    className={cn(QUIET, confirm === `rm:${m.id}` && ARMED_DANGER)}
                  >
                    {confirm === `rm:${m.id}` ? t("general.label.tapToConfirm") : t("general.label.remove2")}
                  </button>
                </>
              ) : null}
            </Person>
          );
        })}
        {team?.invites.map((i) => (
          <li key={i.id} className={ROW}>
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <Initial text={i.email} dashed />
              <div className="min-w-0 flex-1">
                <p className="font-medium break-all">{i.email}</p>
                <p className="text-muted-foreground">{t("general.teamInvited", { date: day(i.created_at, undefined, language) })}</p>
              </div>
            </div>
            <div className={ACTIONS}>
              <TagBox strong>{ROLE_LABEL[i.role]}</TagBox>
              <StatusBox label={t("general.label.invited")} color="amber" />
              {manage ? (
                <>
                  <button
                    type="button"
                    aria-label={t("general.label.sendTheInviteToAgain", { email: i.email })}
                    disabled={busy !== null}
                    onClick={async () => {
                      if (await run(`resend:${i.id}`, () => api.invite(i.email, i.role, true))) {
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
                    onClick={() => twoTap(`inv:${i.id}`, () => api.cancelInvite(i.id))}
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
        {team ? (
          <SettingsRow
            label={t("general.label.members")}
            action={
              manage && canInvite && !inviting ? (
                <button type="button" className={ROW_ACTION_CLASS} disabled={busy !== null} onClick={() => setInviting(true)}>
                  {t("general.label.addMember")}
                </button>
              ) : null
            }
          >
            {inviting ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendInvites();
                }}
                className="flex flex-col gap-3"
              >
                <input
                  type="text"
                  inputMode="email"
                  autoComplete="off"
                  value={emails}
                  onChange={(e) => setEmails(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setInviting(false);
                  }}
                  // The field opens on the owner's own tap: take the focus.
                  ref={(el) => el?.focus()}
                  placeholder={t("general.teamEmailsPlaceholder")}
                  aria-label={t("general.label.theirGoogleEmails")}
                  // 16 px on a phone, so iOS does not zoom into the field.
                  className={cn(INPUT_BASE, "h-8 w-full min-w-0 px-3 text-base sm:text-sm")}
                />
                <div role="radiogroup" aria-label={t("general.label.role")} className="flex flex-col gap-2 sm:flex-row">
                  {INVITE_ROLES.map((r) => (
                    <label
                      key={r}
                      className={cn(
                        "flex flex-1 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3",
                        inviteRole === r ? "border-foreground bg-muted/40" : "border-border",
                      )}
                    >
                      <input
                        type="radio"
                        name="invite-role"
                        value={r}
                        checked={inviteRole === r}
                        onChange={() => setInviteRole(r)}
                        className="accent-foreground mt-1"
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold">{ROLE_LABEL[r]}</span>
                        <span className="text-muted-foreground block">{t(`general.teamRole_${r}`)}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" pending={busy === "invite"} disabled={busy !== null || splitEmails(emails).length === 0}>
                    {busy === "invite"
                      ? t("common.label.sending")
                      : splitEmails(emails).length > 1
                        ? t("general.label.sendInvites", { number: splitEmails(emails).length })
                        : t("general.label.sendInvite")}
                  </Button>
                  <button
                    type="button"
                    className={ROW_ACTION_CLASS}
                    disabled={busy !== null}
                    onClick={() => {
                      setInviting(false);
                      setEmails("");
                    }}
                  >
                    {t("common.label.cancel")}
                  </button>
                  <span className="text-muted-foreground text-[0.8125rem]">{t("general.teamLinkDays")}</span>
                </div>
              </form>
            ) : (
              <span className="text-muted-foreground">
                {!canInvite ? t("organization.addPlaceFirst") : others.length + team.invites.length === 0
                  ? t("general.teamNoEditors")
                  : t("general.teamEditorsCount", { n: others.length + team.invites.length })}
              </span>
            )}
          </SettingsRow>
        ) : null}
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
        {handOver && heir ? (
          <ConfirmDialog
            open
            title={t("organization.handTitle", { name: heir.name ?? heir.email ?? t("general.label.unnamed") })}
            body={
              <>
                {t(atOnce ? "organization.handStaff" : "organization.handBody")}
                {selling > 0 ? ` ${t("organization.handSales", { places: selling })}` : null}
              </>
            }
            confirmLabel={t(atOnce ? "general.label.makeOwner" : "organization.label.sendOffer")}
            busy={busy === "hand"}
            error={error}
            onConfirm={() => void run("hand", () => handOver(heir.id, atOnce)).then((ok) => ok && setHeir(null))}
            onCancel={() => {
              setHeir(null);
              setError(null);
            }}
          />
        ) : null}
    </SettingsCard>
  );
}
