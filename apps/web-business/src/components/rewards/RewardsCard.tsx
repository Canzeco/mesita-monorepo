"use client";

// Rewards › Card (MESITA-7708). A place that never saved its card gets one
// panel: the card as guests see it, 5 · 8 · 10, the optional reward, and one
// button. After that: the switch, the four numbers, the settings and the
// members.
//
// Two writes, never mixed. The switch saves at once with the settings last
// saved, so it never sends a draft. The number and the reward are a draft the
// save bar keeps; a failed save leaves it as it was and says why.

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { SaveBar } from "@/components/place-manage/PlaceSaveBar";
import { PlainCard } from "@/components/place-manage/SettingsRows";
import { Card, CARD_TITLE_CLASS, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { Switch } from "@/components/ui/config";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { getRewards, saveRewards } from "@/lib/api/rewards";
import { attempt } from "@/lib/attempt";
import { draftOf, keepSettings, latestSettings, lineOf, rebase, REWARD_LINE_MAX, VISITS_TO_FILL, rewardsError, type RewardDraft as Draft, type RewardMembers, type Rewards } from "@/lib/rewards";
import type { Result } from "@/lib/api/core";
import { onRovingKey, rovingStop } from "@/lib/roving-radio";
import { rewardsHref } from "@/lib/routes";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { useLeaveGuard } from "@/lib/use-leave-guard";
import { cn } from "@/lib/utils";
import { MembersCard } from "./MembersCard";
import { RewardPicture } from "./RewardPicture";

/** The visits the preview shows as made. */
const SHOWN = 3;

export function RewardsCard({ placeId, rewards, members, canEdit }: { placeId: string; rewards: Rewards; members: Result<RewardMembers> | null; canEdit: boolean }) {
  const t = useT();
  const { place, stats } = rewards;
  const [saved, setSaved] = useState(() => latestSettings(placeId, rewards.settings));
  const [draft, setDraft] = useState(() => draftOf(saved));
  const [busy, setBusy] = useState<"switch" | "draft" | null>(null);
  const [error, setError] = useState<{ on: "switch" | "draft"; text: string } | null>(null);
  const [savedNow, setSavedNow] = useState(false);
  const [justOn, setJustOn] = useState(false);
  // "Saved" goes by itself, as the profile's does.
  useEffect(() => {
    if (!savedNow) return;
    const id = setTimeout(() => setSavedNow(false), 2500);
    return () => clearTimeout(id);
  }, [savedNow]);

  const changed = [
    ...(draft.visits !== saved.visits_to_fill ? [t("rewards.label.number")] : []),
    ...(lineOf(draft.line) !== saved.reward_line ? [t("rewards.label.reward")] : []),
  ];
  const dirty = canEdit && changed.length > 0;
  const guard = useLeaveGuard("rewards", dirty);

  const edit = (next: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setSavedNow(false);
    if (error?.on === "draft") setError(null);
  };

  async function write(on: "switch" | "draft", next: { enabled: boolean; visits_to_fill: number; reward_line: string | null }) {
    if (busy) return false;
    setBusy(on);
    setError(null);
    setSavedNow(false);
    const r = await attempt(saveRewards(placeId, { ...next, nearby_notice: saved.nearby_notice, updated_at: saved.updated_at }));
    let done = r.ok;
    let untouched = false;
    if (r.ok) {
      setSaved(r.data);
      keepSettings(placeId, r.data);
    } else {
      const stale = r.code === "stale";
      // Someone saved since, or the answer was lost (no code): read what is
      // true, so the next save is over it.
      const fresh = stale || !r.code ? await attempt(getRewards(placeId)) : null;
      if (fresh?.ok) {
        const now = fresh.data.settings;
        setSaved(now);
        keepSettings(placeId, now);
        // What was sent is what is there: the lost answer was a yes.
        done = !(stale && on === "switch") && now.updated_at !== saved.updated_at && now.enabled === next.enabled && now.visits_to_fill === next.visits_to_fill && now.reward_line === next.reward_line;
        if (!done || on === "switch") {
          const kept = rebase(draft, saved, now);
          setDraft(kept);
          untouched = kept.visits === now.visits_to_fill && lineOf(kept.line) === now.reward_line;
        }
      }
      // With nothing of ours left to save, it is said by the switch: the save
      // bar would promise changes that are not there.
      if (!done) setError(stale && (on === "switch" || untouched) ? { on: "switch", text: t("rewards.error.staleSwitch") } : { on, text: rewardsError(t, r.code) });
    }
    setBusy(null);
    return done;
  }

  async function turnOn() {
    if (await write("draft", { enabled: true, visits_to_fill: draft.visits, reward_line: lineOf(draft.line) })) {
      setDraft((d) => ({ ...d, line: lineOf(d.line) ?? "" }));
      setJustOn(true);
    }
  }
  async function saveDraft() {
    if (await write("draft", { enabled: saved.enabled, visits_to_fill: draft.visits, reward_line: lineOf(draft.line) })) {
      setDraft((d) => ({ ...d, line: lineOf(d.line) ?? "" }));
      setSavedNow(true);
    }
  }
  async function flip() {
    const on = !saved.enabled;
    if (await write("switch", { enabled: on, visits_to_fill: saved.visits_to_fill, reward_line: saved.reward_line })) setJustOn(on);
  }

  const leave = (
    <ConfirmDialog
      open={guard.asking}
      title={t("rewards.leaveTitle")}
      body={<p>{t("rewards.leaveBody")}</p>}
      confirmLabel={t("profile.label.discardChanges")}
      danger
      onConfirm={guard.leave}
      onCancel={guard.stay}
    />
  );
  const preview = <Preview name={place.name} photo={place.photo} total={draft.visits} line={lineOf(draft.line)} />;
  const fields = <Fields draft={draft} disabled={!canEdit || busy !== null} onEdit={edit} rule={saved.saved} />;

  if (!saved.saved) {
    return (
      <>
        <Card>
          <h2 className={CARD_TITLE_CLASS}>{t("rewards.startTitle")}</h2>
          <p className="text-ds-muted mt-ds-xs text-ds-subhead">{t("rewards.startSub")}</p>
          {canEdit ? null : <Note className="mt-ds-lg">{t("rewards.viewerStart")}</Note>}
          <Columns className="mt-ds-xl" preview={preview}>
            {fields}
            {canEdit ? (
              <button
                type="button"
                onClick={turnOn}
                disabled={busy !== null}
                aria-busy={busy !== null}
                // The page's one main action: the system's pink capsule.
                className={cn("bg-ds-tint text-ds-on-tint h-ds-size-button rounded-ds-full px-ds-2xl text-ds-headline mt-ds-xl inline-flex w-full items-center justify-center font-semibold transition hover:opacity-90 disabled:opacity-ds-disabled sm:w-auto", FOCUS_RING_CLASS)}
              >
                {t("rewards.label.turnOn")}
              </button>
            ) : null}
            <Failed text={error?.text} />
          </Columns>
        </Card>
        {leave}
      </>
    );
  }

  const owed = Math.max(0, stats.cards_filled - stats.rewards_given);
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <Card>
        <div className="gap-ds-lg flex items-center justify-between">
          <div className="min-w-0" aria-live="polite">
            <h2 className={CARD_TITLE_CLASS}>{t(saved.enabled ? "rewards.onTitle" : "rewards.offTitle")}</h2>
            <p className="text-ds-muted mt-ds-xs text-ds-subhead">{t(saved.enabled ? "rewards.onSub" : "rewards.offSub")}</p>
            {!saved.enabled && owed > 0 ? <p className="mt-ds-xs text-ds-subhead font-semibold">{t("rewards.owed", { count: owed })}</p> : null}
          </div>
          {canEdit ? <Switch on={saved.enabled} pending={busy !== null} onClick={flip} label={t("rewards.switchLabel")} /> : null}
        </div>
        {canEdit ? null : <Note className="mt-ds-lg">{t("rewards.viewer")}</Note>}
        <Failed text={error?.on === "switch" ? error.text : null} />
        {justOn && saved.enabled ? (
          <div role="status" className="bg-ds-fill rounded-ds-lg p-ds-lg gap-ds-md mt-ds-lg flex flex-wrap items-center justify-between">
            <p className="text-ds-subhead min-w-0 flex-[1_1_14rem]">{t("rewards.justOn")}</p>
            <Link href={rewardsHref(placeId, "qr")} className={cn(QUIET_PILL_CLASS, "bg-ds-paper")}>
              {t("rewards.label.openQr")}
            </Link>
          </div>
        ) : null}
      </Card>

      <AnalyticsCard
        rows={[
          [t("rewards.label.members"), count(stats.members), t("rewards.membersNote")],
          [t("rewards.label.visits"), count(stats.visits), t("rewards.visitsNote")],
          [t("rewards.label.filled"), count(stats.cards_filled), t("rewards.filledNote")],
          [t("rewards.label.given"), count(stats.rewards_given), t("rewards.givenNote")],
        ]}
      />

      <PlainCard title={t("rewards.label.card")} sub={t("rewards.settingsSub")}>
        <div className="px-4 pb-5 sm:px-6 sm:pb-6">
          <Columns preview={preview}>{fields}</Columns>
        </div>
      </PlainCard>

      <MembersCard placeId={placeId} first={members} />

      <SaveBar
        isDirty={dirty}
        dirtyLabels={changed}
        savePending={busy === "draft"}
        saveError={error?.on === "draft" ? error.text : null}
        saveOk={savedNow}
        onSave={saveDraft}
        onDiscard={() => {
          setDraft(draftOf(saved));
          setError(null);
        }}
      />
      {leave}
    </div>
  );
}

function Columns({ preview, children, className }: { preview: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("@container", className)}>
      <div className="gap-ds-2xl grid grid-cols-1 items-start @2xl:grid-cols-[20.5rem_minmax(0,1fr)] @2xl:gap-ds-3xl">
        {preview}
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}

/** Loyalty › Preview (MESITA-8038): the saved card as a guest sees it, with
 *  the way to change it. A card never saved has nothing to show yet. */
export function CardPreview({ placeId, rewards }: { placeId: string; rewards: Rewards }) {
  const t = useT();
  const { place, settings } = rewards;
  return (
    <Card>
      <div className="gap-ds-lg flex flex-col items-center">
        {settings.saved ? <Preview name={place.name} photo={place.photo} total={settings.visits_to_fill} line={settings.reward_line} /> : <p className="text-ds-muted text-ds-subhead text-center">{t("rewards.previewNone")}</p>}
        <Link href={rewardsHref(placeId, "card")} className={cn(QUIET_PILL_CLASS, "bg-ds-paper")}>
          {t(settings.saved ? "rewards.label.changeInStamps" : "rewards.label.turnOn")}
        </Link>
      </div>
    </Card>
  );
}

function Preview({ name, photo, total, line }: { name: string; photo: string | null; total: number; line: string | null }) {
  const t = useT();
  return (
    <figure className="m-0 w-full max-w-82">
      {/* The system's RewardCard. */}
      <div className="border-ds-separator rounded-ds-xl shadow-ds-card p-ds-lg gap-ds-md bg-ds-paper flex flex-col border">
        <p className="text-ds-title-3 font-semibold break-words">{name}</p>
        <RewardPicture photo={photo} total={total} filled={SHOWN} alt={t("rewards.previewAlt", { n: SHOWN, total })} />
        <div>
          <p className="text-ds-headline font-semibold tabular-nums">{t("rewards.progress", { n: SHOWN, total })}</p>
          {line ? <p className="text-ds-muted text-ds-subhead break-words">{line}</p> : null}
        </div>
      </div>
      <figcaption className="text-ds-muted text-ds-footnote mt-ds-sm px-ds-xs">{t("rewards.preview", { n: SHOWN })}</figcaption>
    </figure>
  );
}

function Fields({ draft, disabled, onEdit, rule }: { draft: Draft; disabled: boolean; onEdit: (next: Partial<Draft>) => void; rule: boolean }) {
  const t = useT();
  const id = useId();
  const stop = rovingStop(VISITS_TO_FILL, draft.visits as (typeof VISITS_TO_FILL)[number]);
  return (
    <div className="gap-ds-xl flex flex-col">
      <div>
        <p id={`${id}n`} className="text-ds-headline font-semibold">{t("rewards.numberTitle")}</p>
        {/* The system's ChoiceBoxes. */}
        <div
          role="radiogroup"
          aria-labelledby={`${id}n`}
          className="gap-ds-sm mt-ds-md grid max-w-lg grid-cols-3"
          onKeyDown={(e) => (disabled ? undefined : onRovingKey(e, VISITS_TO_FILL, draft.visits as (typeof VISITS_TO_FILL)[number], (visits) => onEdit({ visits })))}
        >
          {VISITS_TO_FILL.map((n) => {
            const on = n === draft.visits;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={n === stop ? 0 : -1}
                disabled={disabled}
                onClick={() => onEdit({ visits: n })}
                className={cn(
                  "rounded-ds-lg text-ds-title-2 bg-ds-paper min-h-16 font-bold tabular-nums transition-shadow disabled:cursor-default",
                  on ? "ring-ds-ink ring-2 ring-inset" : "ring-ds-border hover:ring-ds-muted ring-1 ring-inset",
                  disabled && !on && "text-ds-muted",
                  // The kit's ring would hide the pick, so focus is an outline.
                  "focus-visible:outline-ds-tint focus-visible:outline-2 focus-visible:outline-offset-2",
                )}
              >
                {n}
              </button>
            );
          })}
        </div>
        {rule ? <p className="text-ds-muted text-ds-footnote mt-ds-sm">{t("rewards.numberRule")}</p> : null}
      </div>
      <div>
        <label htmlFor={`${id}r`} className="text-ds-headline block font-semibold">{t("rewards.rewardTitle")}</label>
        <input
          id={`${id}r`}
          value={draft.line}
          maxLength={REWARD_LINE_MAX}
          disabled={disabled}
          placeholder={t("rewards.rewardPlaceholder")}
          aria-describedby={`${id}h`}
          onChange={(e) => onEdit({ line: e.target.value })}
          className={cn(INPUT_BASE, "mt-ds-md px-ds-lg h-12 max-w-lg")}
        />
        <p id={`${id}h`} className="text-ds-muted text-ds-footnote mt-ds-sm gap-x-ds-lg flex max-w-lg flex-wrap justify-between">
          <span>{t("rewards.rewardHint")}</span>
          <span className="tabular-nums">{t("rewards.chars", { n: draft.line.length, max: REWARD_LINE_MAX })}</span>
        </p>
      </div>
    </div>
  );
}

function Note({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("bg-status-grey text-status-grey-foreground rounded-ds-md px-ds-lg py-ds-md text-ds-subhead", className)}>{children}</p>;
}

function Failed({ text }: { text?: string | null }) {
  return text ? <p role="alert" className={cn(ERROR_BOX_CLASS, "text-ds-subhead mt-ds-lg")}>{text}</p> : null;
}
