"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Copy, Send } from "lucide-react";
import { Instagram } from "@/components/shared/instagram-icon";
import { cn, errMsg } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { EmptyState, Skeleton, SkeletonLine, Spinner } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { InstagramStatusMark } from "@/components/consumer/InstagramStatusMark";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { InstagramHandleField } from "@/components/consumer/me/InstagramHandleField";
import { IconChip, ME_BUTTON_CLASS, SettingsGroup } from "@/components/consumer/me/settings-rows";
import { INSTAGRAM_PHOTO_LABEL } from "@/lib/instagram-photo-copy";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { EFError } from "@/lib/api/_invoke";
import {
  apiDisconnectInstagram,
  apiFetchConsumerProfile,
  apiInstagramChannel,
  apiInstagramDmStatus,
  apiSetInstagram,
  apiStartInstagramDm,
  apiUpdateConsumerProfile,
  dmVerified,
  type ConsumerProfile,
  type InstagramChannel,
  type InstagramDmClaim,
} from "@/lib/api/profile";
import { normalizeInstagramHandle } from "@mesita/place-profile/lib/instagram-handle";
import { SHEET_BODY_CLASS, SHEET_CANCEL_BUTTON_CLASS, SHEET_TITLE_CLASS } from "@/lib/ui-classes";
import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import { href } from "@/lib/routes/href";
import { PROFILE_KEY, writeCached } from "@/lib/screen-cache";
import { signHref } from "@/lib/anonymous";
import { useViewer } from "@/lib/identity-context";
import { useConsumerProfile } from "@/lib/use-consumer-profile";
import { useT } from "@/i18n/useT";

// ME › INSTAGRAM, OPEN TO EVERY GUEST from the Me grid (MESITA-5223). JUST
// A HANDLE (Pato, 2026-11-30, MESITA-5296: "everyone can have an instagram
// but not verified"): the handle wears Verified (black
// ✓) or Not verified (grey ?, MESITA-5341), nothing in between. One DM from that account
// verifies it; Verify shows only while the server answers channel "dm"
// (off in Genesis, MESITA-5750). No follower question.
// THE PHOTO SWITCH (MESITA-5233): "Use my Instagram profile picture on
// Mesita", the guest's yes to a copy at the next DM check; adults only; a no
// never takes the current picture down (MESITA-4349). The server decides
// what its sub-line says (instagram_photo_state).

// IN THE GUEST'S LANGUAGE (MESITA-5819): every explanation, hint and error
// below is `me.instagram.*` of the catalogs (the photo lines are
// lib/instagram-photo-copy.ts's English, keyed by the same state); buttons,
// panel titles and Verified / Not verified stay English.

/** The number of points the photo question lists (`me.instagram.ask.N`). */
const PHOTO_ASK_POINT_COUNT = 4;

const DM_POLL_MS = 3_000;

const QUIET_BUTTON_CLASS =
  "bg-muted text-foreground hover:bg-muted/70 flex items-center justify-center gap-2 transition disabled:pointer-events-none disabled:opacity-60";

/** Reads the saved row, so every screen sees it, and the shell's identity. */
function useReload() {
  const supabase = useBrowserSupabase();
  const router = useRouter();
  return async () => {
    const { consumer } = await apiFetchConsumerProfile(supabase);
    writeCached(PROFILE_KEY, consumer);
    router.refresh();
  };
}

/** /me/instagram: signed out goes to the sign-in and back here. */
export function InstagramPage() {
  const router = useRouter();
  const viewer = useViewer();
  const here = href("meInstagram");
  useEffect(() => {
    if (viewer === "anonymous") router.replace(signHref(here));
  }, [viewer, router, here]);
  const t = useT();
  const { data: profile, error, reload } = useConsumerProfile();
  return (
    <MeScreen title="Instagram">
      {/* A failed read is the centred empty state with Try again, never a
          skeleton that waits forever (MESITA-6050). */}
      {profile ? (
        <InstagramSettings profile={profile} />
      ) : error ? (
        <EmptyState
          icon={Instagram}
          title={t("me.routeError.title")}
          description={t("me.checkConnection")}
          action={{ label: "Try again", onClick: reload }}
        />
      ) : (
        <InstagramSettingsSkeleton />
      )}
    </MeScreen>
  );
}

/** InstagramSettings while the profile loads (MESITA-5319: the real frame,
 *  only data grey): the "Your Instagram" panel (the handle's row, then its
 *  button), then the Photo panel's button. */
export function InstagramSettingsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <SettingsGroup title="Your Instagram">
        <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
            <SkeletonLine className="min-w-0 flex-1 text-base" bar="w-36" />
          </div>
          <Skeleton className={cn(ME_BUTTON_CLASS, "w-full")} />
        </div>
      </SettingsGroup>
      <SettingsGroup title="Photo">
        <div className="px-4 pt-1 pb-4">
          <Skeleton className={cn(ME_BUTTON_CLASS, "w-full")} />
        </div>
      </SettingsGroup>
    </div>
  );
}

/** The handle and its status in one card, then the photo switch. */
export function InstagramSettings({ profile }: { profile: ConsumerProfile }) {
  const [editing, setEditing] = useState(false);
  const handle = profile.instagram_handle;
  return handle && !editing ? (
    <>
      <VerifyCard
        key={`${handle}:${profile.instagram_proved_at ?? ""}`}
        profile={profile}
        handle={handle}
        onEdit={() => setEditing(true)}
      />
      {!profile.social_lock && <PhotoButton profile={profile} />}
    </>
  ) : (
    <HandleForm current={handle} onDone={() => setEditing(false)} />
  );
}

/** The photo yes (MESITA-5233) as ONE BUTTON (MESITA-5301): each tap says
 *  yes again, so a guest can ask for a fresh copy; the server copies it at
 *  the next DM check and its state line says where it stands. A tap asks
 *  first, and the server takes one yes an hour (MESITA-5342: "open a quick
 *  confirmation modal" · "only once every hour"). */
function PhotoButton({ profile }: { profile: ConsumerProfile }) {
  const supabase = useBrowserSupabase();
  const reload = useReload();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  // The guest says the account is theirs before anything is copied.
  const [owned, setOwned] = useState(false);
  const t = useT();
  const handle = profile.instagram_handle ?? "";
  const state = profile.instagram_photo_state ?? "not_live";
  const line = state === "off" ? "" : t(`me.instagram.photoLine.${state}`);

  async function use() {
    if (busy) return;
    setBusy(true);
    try {
      await apiUpdateConsumerProfile(supabase, { use_instagram_photo: true });
      setAsking(false);
      await reload();
      toast.success(t("me.instagram.copying"));
    } catch (err) {
      setAsking(false);
      toast.error(errMsg(err, t("me.instagram.saveFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsGroup title="Photo">
      <div className="flex flex-col gap-2 px-4 pt-1 pb-4">
        <button
          type="button"
          onClick={() => {
            setOwned(false);
            setAsking(true);
          }}
          disabled={busy}
          className={cn(ME_BUTTON_CLASS, QUIET_BUTTON_CLASS)}
          data-instagram-photo
        >
          <Instagram className="h-4 w-4" aria-hidden />
          {INSTAGRAM_PHOTO_LABEL}
        </button>
        {line && <p className="text-muted-foreground type-label text-center">{line}</p>}
      </div>
      <LocalDialog open={asking} onClose={() => !busy && setAsking(false)} ariaLabel="Use your Instagram photo?">
        <div className={SHEET_BODY_CLASS} data-instagram-photo-ask>
          <h2 className={SHEET_TITLE_CLASS}>{t("me.instagram.askTitle")}</h2>
          <ul className="text-muted-foreground type-body mt-2 flex list-disc flex-col gap-1 pl-5 leading-snug">
            {Array.from({ length: PHOTO_ASK_POINT_COUNT }, (_, i) => (
              <li key={i}>{t(`me.instagram.ask.${i}`, { handle })}</li>
            ))}
          </ul>
          <label className="text-foreground type-body mt-4 flex cursor-pointer items-start gap-3 leading-snug">
            <input
              type="checkbox"
              checked={owned}
              onChange={(e) => setOwned(e.target.checked)}
              className="accent-foreground mt-0.5 h-5 w-5 shrink-0"
              data-instagram-photo-own
            />
            <span>{t("me.instagram.acknowledge", { handle })}</span>
          </label>
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={() => setAsking(false)} disabled={busy} className={SHEET_CANCEL_BUTTON_CLASS}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void use()}
              disabled={busy || !owned}
              className="bg-foreground text-background flex flex-1 items-center justify-center gap-2 rounded-lg py-3 text-sm font-semibold transition disabled:opacity-40"
              data-instagram-photo-confirm
            >
              {busy && <Spinner size="sm" className="border-background/40 border-t-background" />}
              Use photo
            </button>
          </div>
        </div>
      </LocalDialog>
    </SettingsGroup>
  );
}

function HandleForm({ current, onDone }: { current: string | null; onDone: () => void }) {
  const supabase = useBrowserSupabase();
  const reload = useReload();
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const t = useT();
  const handle = normalizeInstagramHandle(raw);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!handle || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await apiSetInstagram(supabase, handle);
      await reload();
      onDone();
    } catch (err) {
      setFailed(errMsg(err, t("me.instagram.saveFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsGroup title="Your Instagram">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3 px-4 pt-1 pb-4" noValidate data-instagram-form>
        {!current && <p className="text-muted-foreground text-sm">{t("me.instagram.addLine")}</p>}
        <InstagramHandleField
          id="me-instagram"
          value={raw}
          onChange={(v) => {
            setRaw(v);
            setFailed(null);
          }}
        />
        {current && (
          <p className="text-muted-foreground type-label">
            {t("me.instagram.newHandle", { handle: current })}
          </p>
        )}
        {failed && (
          <p role="alert" className="text-destructive type-label">
            {failed}
          </p>
        )}
        <Button type="submit" disabled={!handle || busy} className={cn(ME_BUTTON_CLASS, "w-full")}>
          {busy ? "Saving…" : current ? "Save" : "Continue"}
        </Button>
        {current && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onDone} disabled={busy} className={cn(ME_BUTTON_CLASS, QUIET_BUTTON_CLASS)}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setRemoving(true)}
              disabled={busy}
              className={cn(ME_BUTTON_CLASS, QUIET_BUTTON_CLASS, "text-destructive")}
              data-instagram-disconnect
            >
              Remove
            </button>
          </div>
        )}
        <p className="text-muted-foreground type-label text-center">{t("me.instagram.noPassword")}</p>
      </form>
      {current && <RemoveDialog open={removing} handle={current} onClose={() => setRemoving(false)} />}
    </SettingsGroup>
  );
}

// VERIFY BY ONE DM. Verify fetches the code, so the send button is a plain
// link: the tap copies the code and opens Instagram in one gesture (an await
// would get the tab blocked on iOS). Verify shows only while the server answers
// channel "dm"; off (no Meta secrets, or instagram_verification off: Genesis,
// MESITA-5750) there is no way to verify, only a line that says so.
function VerifyCard({ profile, handle, onEdit }: { profile: ConsumerProfile; handle: string; onEdit: () => void }) {
  const supabase = useBrowserSupabase();
  const reload = useReload();
  const [channel, setChannel] = useState<InstagramChannel | null>(null);
  const [busy, setBusy] = useState(false);
  const [claim, setClaim] = useState<InstagramDmClaim | null>(null);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<"wrong_account" | "expired" | "failed" | null>(null);
  const verified = Boolean(profile.instagram_proved_at);
  const t = useT();

  useEffect(() => {
    let cancelled = false;
    apiInstagramChannel(supabase)
      .then((c) => {
        if (!cancelled) setChannel(c);
      })
      .catch(() => {
        if (!cancelled) setChannel({ channel: "off" });
      });
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  useEffect(() => {
    if (!claim || !sent) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const status = await apiInstagramDmStatus(supabase);
        if (cancelled) return;
        if (dmVerified(status, claim.handle)) {
          toast.success(t("me.instagram.verified", { handle: claim.handle }));
          setClaim(null);
          await reload();
          return;
        }
        if (status.status === "expired" || status.status === "none") {
          setClaim(null);
          setSent(false);
          setProblem("expired");
          return;
        }
        setProblem(status.status === "wrong_account" ? "wrong_account" : null);
      } catch (err) {
        // Verifying was switched off mid-claim: stop waiting, show the off line.
        if (err instanceof EFError && err.code === "dm_unavailable") {
          if (cancelled) return;
          setClaim(null);
          setSent(false);
          setChannel({ channel: "off" });
          return;
        }
        // Any other failed read is retried on the next tick.
      }
      if (!cancelled) timer = setTimeout(tick, DM_POLL_MS);
    };
    timer = setTimeout(tick, DM_POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `reload` is rebuilt each render; the poll belongs to the claim.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claim, sent, supabase]);

  async function start() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      setClaim(await apiStartInstagramDm(supabase));
      setSent(false);
    } catch {
      setProblem("failed");
    } finally {
      setBusy(false);
    }
  }

  const live = channel?.channel === "dm";

  return (
    <SettingsGroup title="Your Instagram">
      <div className="flex flex-col gap-3 px-4 pt-1 pb-4" data-instagram-verify>
        <div className="flex items-center gap-3">
          <IconChip tint="instagram">
            <Instagram className="h-[18px] w-[18px]" />
          </IconChip>
          {/* The status sits under the handle (Pato, 2026-12-06, MESITA-6267:
              "optimize horizontal space"): the line holds only icon · handle
              · Edit, so a long handle still fits a phone. */}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-base font-semibold">@{handle}</span>
            <span
              className="text-muted-foreground flex items-center gap-1.5 text-sm"
              data-instagram-status={verified ? "verified" : "not-verified"}
            >
              <InstagramStatusMark verified={verified} size="sm" />
              {verified ? "Verified" : "Not verified"}
            </span>
          </span>
          <button
            type="button"
            onClick={onEdit}
            className="text-muted-foreground hover:text-foreground min-h-11 shrink-0 text-sm font-semibold underline underline-offset-2"
            data-instagram-change
          >
            Edit
          </button>
        </div>
        {claim ? (
          <>
            <button
              type="button"
              onClick={() => {
                setSent(true);
                // No clipboard rejects too: the tap says so, never throws.
                void Promise.resolve()
                  .then(() => navigator.clipboard.writeText(claim.code))
                  .then(
                    () => toast(t("me.instagram.codeCopied")),
                    () => toast.error(t("me.instagram.copyFailed")),
                  );
              }}
              aria-label={`Your code ${claim.code}, tap to copy`}
              className={cn(QUIET_BUTTON_CLASS, "h-12 w-full rounded-xl text-base font-semibold tabular-nums")}
              data-instagram-dm-code
            >
              {claim.code}
              <Copy className="h-4 w-4" aria-hidden />
            </button>
            <p className="text-muted-foreground type-label">
              {t("me.instagram.pasteCode", { account: claim.account, handle: claim.handle })}
            </p>
            <a
              href={claim.link}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                void navigator.clipboard?.writeText(claim.code).catch(() => {});
                setSent(true);
              }}
              className={cn(ME_BUTTON_CLASS, "bg-foreground text-paper flex w-full items-center justify-center gap-2")}
              data-instagram-dm-start
            >
              <Send className="h-4 w-4" aria-hidden />
              Send my code on Instagram
            </a>
            {sent && problem !== "wrong_account" && (
              <p className="text-muted-foreground type-label flex items-center justify-center gap-2" aria-live="polite">
                <Spinner size="sm" />
                {t("me.instagram.waiting")}
              </p>
            )}
          </>
        ) : !verified ? (
          <>
            {live && (
              <Button
                type="button"
                onClick={() => void start()}
                disabled={busy}
                className={cn(ME_BUTTON_CLASS, "w-full")}
                data-instagram-verify-start
              >
                {busy ? <Spinner size="sm" /> : null}
                Verify
              </Button>
            )}
            {channel && !live && (
              <p className="text-muted-foreground type-label text-center" data-instagram-verify-off>
                {t("me.instagram.verifyOff")}
              </p>
            )}
          </>
        ) : null}

        <div aria-live="polite">
          {problem && (
            <p className="text-destructive type-label" data-instagram-verify-problem={problem}>
              {problem === "wrong_account"
                ? t("me.instagram.wrongAccount", { handle })
                : problem === "expired"
                  ? t("me.instagram.codeExpired")
                  : t("me.instagram.codeFailed")}
            </p>
          )}
        </div>
      </div>
    </SettingsGroup>
  );
}

function RemoveDialog({ open, handle, onClose }: { open: boolean; handle: string; onClose: () => void }) {
  const supabase = useBrowserSupabase();
  const reload = useReload();
  const [busy, setBusy] = useState(false);
  const t = useT();

  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      await apiDisconnectInstagram(supabase);
      await reload();
    } catch (err) {
      toast.error(errMsg(err, t("me.instagram.removeFailed")));
      setBusy(false);
    }
  }

  return (
    <LocalDialog open={open} onClose={() => !busy && onClose()} ariaLabel="Remove Instagram">
      <div className={SHEET_BODY_CLASS}>
        <h2 className={SHEET_TITLE_CLASS}>{t("me.instagram.removeTitle", { handle })}</h2>
        <p className="text-muted-foreground type-body mt-2 leading-snug">
          {t("me.instagram.removeBody")}
        </p>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className={`${SHEET_CANCEL_BUTTON_CLASS} disabled:opacity-60`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void remove()}
            disabled={busy}
            className="bg-destructive flex flex-1 items-center justify-center gap-2 rounded-lg py-3 text-sm font-semibold text-white transition disabled:opacity-60"
            data-instagram-disconnect-confirm
          >
            {busy && <Spinner size="sm" className="border-white/40 border-t-white" />}
            {busy ? "Removing…" : "Remove"}
          </button>
        </div>
      </div>
    </LocalDialog>
  );
}
