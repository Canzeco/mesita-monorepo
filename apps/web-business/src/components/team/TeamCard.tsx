"use client";

// Team (MESITA-3120; Settings' one box for it since
// MESITA-3157, Pato: "who runs this place is in settings… with a more
// friendly UI. One place can only have one owner, and multiple editors").
// One owner and its editors, per place (no organization layer). Everyone on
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
// role box, so the old Place card's Your role row is no longer needed.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { StatusBox, TagBox } from "@/components/place-manage/VoucherBadge";
import { LoadFailed } from "@/components/shell/Page";
import { ROW_ACTION_CLASS, ROW_PAD, SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { Button } from "@/components/ui/config";
import { INPUT_BASE } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { decideVerification, getTeam, inviteEditor, removeMember, transferOwner, type Team, type TeamMember } from "@/lib/business-api";
import { day } from "@/lib/format";
import { attempt } from "@/lib/attempt";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

const ERROR_CODES = new Set(["already_invited", "bad_email", "self", "owner_only", "cannot_remove_owner", "not_an_editor"]);

const ROW = cn("flex flex-col gap-3 text-sm sm:flex-row sm:items-center", ROW_PAD);
const ACTIONS = "flex shrink-0 flex-wrap items-center gap-2 pl-12 sm:pl-0";
const QUIET = cn(
  "border-border hover:bg-muted inline-flex h-10 shrink-0 items-center justify-center rounded-full border px-4 text-sm font-semibold transition-colors disabled:opacity-50",
  FOCUS_RING_CLASS,
);
/** An armed two-tap button: the second tap takes access away. */
const ARMED_DANGER = "border-destructive bg-destructive text-destructive-foreground hover:bg-destructive hover:opacity-90";
/** An armed two-tap button: the second tap hands the place over. */
const ARMED_MAIN = "border-action-business bg-action-business text-action-business-foreground hover:bg-action-business hover:opacity-90";

/** How long an armed two-tap button waits for its second tap. */
const ARM_MS = 5000;

const ROLE: Record<TeamMember["role"], string> = { owner: "Owner", editor: "Editor" };

/** A person's initial in a grey disc, the place every row's face sits. */
function Initial({ text }: { text: string }) {
  return (
    <span aria-hidden className="bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold uppercase">
      {text.trim().charAt(0) || "?"}
    </span>
  );
}

function Person({ m, children }: { m: TeamMember; children?: React.ReactNode }) {
  const label = m.name ?? m.email ?? "Unnamed";
  return (
    <li className={ROW}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Initial text={label} />
        <div className="min-w-0 flex-1">
          <p className="font-medium break-words">
            {label}
            {m.me ? <span className="text-muted-foreground font-normal"> · You</span> : null}
          </p>
          {m.email && m.email !== label ? <p className="text-muted-foreground break-all">{m.email}</p> : null}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <TagBox strong>{ROLE[m.role]}</TagBox>
            {m.live ? null : <StatusBox label="Verification ended" color="amber" />}
          </div>
        </div>
      </div>
      {children ? <div className={ACTIONS}>{children}</div> : null}
    </li>
  );
}

export function TeamCard({ placeId, revokeOwner = false }: { placeId: string; revokeOwner?: boolean }) {
  const t = useT();
  const router = useRouter();
  const { language } = useLanguage();
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await attempt(getTeam(placeId));
    if (r.ok) setTeam(r.data);
    else setError(r.error);
  }, [placeId]);

  useEffect(() => {
    let live = true;
    attempt(getTeam(placeId)).then((r) => {
      if (!live) return;
      if (r.ok) setTeam(r.data);
      else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [placeId]);

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string; code?: string | null }>) {
    setBusy(key);
    setError(null);
    const r = await attempt(fn());
    setBusy(null);
    setConfirm(null);
    if (!r.ok) {
      setError((r.code && ERROR_CODES.has(r.code) ? t(`general.teamError_${r.code}`) : null) || r.error || "Something went wrong");
      return false;
    }
    await load();
    // The console's role (nav, other cards) is a server render: read it again.
    router.refresh();
    return true;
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

  const manage = team?.role === "owner" || team?.role === "superadmin";
  const staff = team?.role === "superadmin";
  const owner = team?.members.find((m) => m.role === "owner") ?? null;
  const editors = team?.members.filter((m) => m.role === "editor") ?? [];

  return (
    <SettingsCard
      title="Team"
      sub={team ? t(team.role === "superadmin" ? "general.teamYouStaff" : team.role === "owner" ? "general.teamYouOwner" : "general.teamYouEditor") : t("general.teamAbout")}
    >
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
          <Person m={owner}>
            {staff && revokeOwner ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => twoTap(`revoke:${owner.id}`, () => decideVerification({ managerId: owner.id, decision: "revoke" }))}
                onBlur={disarm(`revoke:${owner.id}`)}
                className={cn(QUIET, confirm === `revoke:${owner.id}` && ARMED_DANGER)}
              >
                {confirm === `revoke:${owner.id}` ? "Tap to confirm" : "Revoke"}
              </button>
            ) : null}
          </Person>
        ) : null}
        {editors.map((m) => (
          <Person key={m.id} m={m}>
            {manage ? (
              <>
                <button
                  type="button"
                  disabled={busy !== null || !m.live}
                  onClick={() => twoTap(`own:${m.id}`, () => transferOwner(placeId, m.id))}
                  onBlur={disarm(`own:${m.id}`)}
                  className={cn(QUIET, confirm === `own:${m.id}` && ARMED_MAIN)}
                >
                  {confirm === `own:${m.id}` ? "Tap to confirm" : "Make owner"}
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${m.name ?? m.email ?? "editor"}`}
                  disabled={busy !== null}
                  onClick={() => twoTap(`rm:${m.id}`, () => removeMember(placeId, { managerId: m.id }))}
                  onBlur={disarm(`rm:${m.id}`)}
                  className={cn(QUIET, confirm === `rm:${m.id}` && ARMED_DANGER)}
                >
                  {confirm === `rm:${m.id}` ? "Tap to confirm" : "Remove"}
                </button>
              </>
            ) : null}
          </Person>
        ))}
        {team?.invites.map((i) => (
          <li key={i.id} className={ROW}>
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <Initial text={i.email} />
              <div className="min-w-0 flex-1">
                <p className="font-medium break-all">{i.email}</p>
                <p className="text-muted-foreground">{t("general.teamInvited", { date: day(i.created_at, undefined, language) })}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <StatusBox label="Invited" color="amber" />
                </div>
              </div>
            </div>
            {manage ? (
              <div className={ACTIONS}>
                <button
                  type="button"
                  aria-label={`Cancel the invite for ${i.email}`}
                  disabled={busy !== null}
                  onClick={() => twoTap(`inv:${i.id}`, () => removeMember(placeId, { inviteId: i.id }))}
                  onBlur={disarm(`inv:${i.id}`)}
                  className={cn(QUIET, confirm === `inv:${i.id}` && ARMED_DANGER)}
                >
                  {confirm === `inv:${i.id}` ? "Tap to confirm" : "Cancel"}
                </button>
              </div>
            ) : null}
          </li>
        ))}
        {team ? (
          <SettingsRow
            label="Editors"
            action={
              manage && !inviting ? (
                <button type="button" className={ROW_ACTION_CLASS} disabled={busy !== null} onClick={() => setInviting(true)}>
                  Invite editor
                </button>
              ) : null
            }
          >
            {inviting ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!email.trim()) return;
                  if (await run("invite", () => inviteEditor(placeId, email.trim()))) {
                    setEmail("");
                    setInviting(false);
                  }
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setInviting(false);
                  }}
                  // The field opens on the owner's own tap: take the focus.
                  ref={(el) => el?.focus()}
                  placeholder="Their Google email"
                  aria-label="Editor's Google email"
                  // 16 px on a phone, so iOS does not zoom into the field.
                  className={cn(INPUT_BASE, "h-10 min-w-0 flex-1 px-4 text-base sm:max-w-80 sm:text-sm")}
                />
                <Button type="submit" pending={busy === "invite"} disabled={busy !== null || !email.trim()}>
                  {busy === "invite" ? "Inviting…" : "Invite"}
                </Button>
                <button
                  type="button"
                  className={ROW_ACTION_CLASS}
                  disabled={busy !== null}
                  onClick={() => {
                    setInviting(false);
                    setEmail("");
                  }}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <span className="text-muted-foreground">
                {editors.length + team.invites.length === 0
                  ? t("general.teamNoEditors")
                  : t("general.teamEditorsCount", { n: editors.length + team.invites.length })}
              </span>
            )}
          </SettingsRow>
        ) : null}
        {team && error ? (
          <li className={ROW_PAD}>
            <p role="alert" className={ERROR_BOX_CLASS}>
              {error}
            </p>
          </li>
        ) : null}
    </SettingsCard>
  );
}
