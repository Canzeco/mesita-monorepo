import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { RewardPicture } from "@/components/reward-picture";
import { StatGrid } from "@/components/stat-grid";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { businessColors as colors, pressedStyle, radius, shadow, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ErrorLine, FreeRow, PlainCard } from "../components/settings-card";
import { count } from "../monitor/model";
import { codeOf, getRewards, REWARD_LINE_MAX, rewardsError, saveRewards, VISITS_TO_FILL, type Rewards, type RewardSettings } from "./api";
import { rewardsDrafts, type RewardsDraft } from "./draft";
import { MembersCard } from "./members-card";
import { RewardsNote } from "./notes";

const draftOf = (s: RewardSettings): RewardsDraft => ({ visits: s.visits_to_fill, line: s.reward_line ?? "", base: s, dirty: false });
/** As the server stores it: trimmed, single spaces, nothing for empty. */
const lineOf = (line: string) => line.trim().replace(/\s+/g, " ") || null;
const isDirty = (d: RewardsDraft) => d.visits !== d.base.visits_to_fill || lineOf(d.line) !== d.base.reward_line;
/** A draft moved onto newer settings: only what was typed stays. */
const rebase = (d: RewardsDraft, now: RewardSettings): RewardsDraft => ({
  visits: d.visits !== d.base.visits_to_fill ? d.visits : now.visits_to_fill,
  line: lineOf(d.line) !== d.base.reward_line ? d.line : (now.reward_line ?? ""),
  base: now,
  dirty: false,
});
/** Kept while it says anything the settings do not. */
const keep = (placeId: string, d: RewardsDraft) => {
  const dirty = isDirty(d);
  rewardsDrafts.set(placeId, dirty || d.line !== (d.base.reward_line ?? "") ? { ...d, dirty } : null);
};
/** The visits the preview shows as made. */
const SHOWN = 3;

/** The page's state, held by the screen so its save bar can sit under the
 *  scroller. Two writes, never mixed (the web's RewardsCard): the switch saves
 *  at once with the settings last saved, so it never sends a draft; the number
 *  and the reward are a draft the save bar keeps, and a failed save leaves it
 *  as it was and says why. */
export function useRewardsForm(placeId: string, rewards: Rewards | undefined, queryKey: readonly unknown[], canEdit: boolean, t: BusinessT) {
  const client = useQueryClient();
  const stored = rewardsDrafts.use(placeId);
  const [busy, setBusy] = useState<"switch" | "draft" | null>(null);
  const [error, setError] = useState<{ on: "switch" | "draft"; text: string } | null>(null);
  const [savedNow, setSavedNow] = useState(false);
  const [justOn, setJustOn] = useState(false);
  // "Saved" goes by itself, as Profile's does.
  useEffect(() => {
    if (!savedNow) return;
    const id = setTimeout(() => setSavedNow(false), 2500);
    return () => clearTimeout(id);
  }, [savedNow]);
  const saved = rewards?.settings ?? null;
  /** A held draft that changes nothing never hides newer settings. */
  const live = (d: RewardsDraft | null) => (d && (d.dirty || d.base.updated_at === saved?.updated_at) ? d : null);
  const held = live(stored);
  const draft = saved ? ((canEdit ? held : null) ?? draftOf(saved)) : null;
  const changed =
    draft
      ? [
          ...(draft.visits !== draft.base.visits_to_fill ? [t("rewards.label.number")] : []),
          ...(lineOf(draft.line) !== draft.base.reward_line ? [t("rewards.label.reward")] : []),
        ]
      : [];

  const edit = (next: { visits?: number; line?: string }) => {
    if (!saved) return;
    keep(placeId, { ...(live(rewardsDrafts.get(placeId)) ?? draftOf(saved)), ...next });
    setSavedNow(false);
    setError((e) => (e?.on === "draft" ? null : e));
  };
  // A read that left before the save would put the old settings back.
  const show = async (settings: RewardSettings) => {
    await client.cancelQueries({ queryKey });
    client.setQueryData<Rewards>(queryKey, (now) => (now ? { ...now, settings } : now));
  };
  /** The held draft onto `now`; with `from`, only when it was typed over that. */
  const moveDraft = (now: RewardSettings, from?: string | null) => {
    const d = rewardsDrafts.get(placeId);
    if (d && (from === undefined || d.base.updated_at === from)) keep(placeId, rebase(d, now));
  };

  async function write(on: "switch" | "draft", next: { enabled: boolean; visits_to_fill: number; reward_line: string | null }): Promise<boolean> {
    if (busy || !saved || !draft) return false;
    // The switch goes over what the page shows; a draft over what it was typed on.
    const base = on === "switch" ? saved : draft.base;
    setBusy(on);
    setError(null);
    setSavedNow(false);
    // A read under way would put the old settings back over this save.
    await client.cancelQueries({ queryKey });
    try {
      const settings = await saveRewards(placeId, { ...next, nearby_notice: base.nearby_notice, updated_at: base.updated_at });
      if (on === "draft") rewardsDrafts.set(placeId, null);
      else moveDraft(settings, base.updated_at);
      await show(settings);
      return true;
    } catch (err) {
      const stale = codeOf(err) === "stale";
      // Someone saved since, or the answer was lost: read what is true, so the
      // next save is over it.
      const lost = err instanceof EdgeError && err.retry === "reconcile-first";
      const fresh = stale || lost ? await getRewards(placeId).catch(() => null) : null;
      if (fresh) {
        const now = fresh.settings;
        await show(now);
        // What was sent is what is there: the lost answer was a yes.
        const done = !(stale && on === "switch") && now.updated_at !== base.updated_at && now.enabled === next.enabled && now.visits_to_fill === next.visits_to_fill && now.reward_line === next.reward_line;
        if (done && on === "draft") rewardsDrafts.set(placeId, null);
        else moveDraft(now);
        if (done) return true;
      }
      // With nothing of ours left to save, it is said by the switch: the save
      // bar would promise changes that are not there.
      const untouched = fresh !== null && !rewardsDrafts.get(placeId)?.dirty;
      setError(stale && (on === "switch" || untouched) ? { on: "switch", text: t("rewards.error.staleSwitch") } : { on, text: rewardsError(t, err) });
      return false;
    } finally {
      setBusy(null);
    }
  }

  return {
    saved,
    draft,
    changed: canEdit ? changed : [],
    busy,
    error,
    savedNow,
    justOn,
    edit,
    turnOn: async () => {
      if (draft && (await write("draft", { enabled: true, visits_to_fill: draft.visits, reward_line: lineOf(draft.line) }))) setJustOn(true);
    },
    save: async () => {
      if (draft && saved && (await write("draft", { enabled: draft.base.enabled, visits_to_fill: draft.visits, reward_line: lineOf(draft.line) }))) setSavedNow(true);
    },
    flip: async () => {
      if (!saved) return;
      const on = !saved.enabled;
      if (await write("switch", { enabled: on, visits_to_fill: saved.visits_to_fill, reward_line: saved.reward_line })) setJustOn(on);
    },
    discard: () => {
      rewardsDrafts.set(placeId, null);
      setError(null);
    },
  };
}
type RewardsForm = ReturnType<typeof useRewardsForm>;

/** REWARDS › CARD (the web's RewardsCard, MESITA-7708). A place that never
 *  saved its card gets one panel: the card as guests see it, 5 · 8 · 10, the
 *  optional reward, and one button. After that: the switch, the four numbers,
 *  the settings and the members. */
export function CardView({ placeId, rewards, form, canEdit, t, lng, onQr }: { placeId: string; rewards: Rewards; form: RewardsForm; canEdit: boolean; t: BusinessT; lng: string; onQr: () => void }) {
  const { saved, draft, busy, error } = form;
  if (!saved || !draft) return null;
  const { place, stats } = rewards;
  const body = (
    <>
      <Preview name={place.name} photo={place.photo ?? null} total={draft.visits} line={lineOf(draft.line)} t={t} />
      <Fields draft={draft} disabled={!canEdit || busy !== null} onEdit={form.edit} rule={saved.saved} t={t} />
    </>
  );

  if (!saved.saved) {
    return (
      <PlainCard title={t("rewards.startTitle")} sub={t("rewards.startSub")}>
        <View style={styles.body}>
          {canEdit ? null : <RewardsNote text={t("rewards.viewerStart")} />}
          {body}
          {canEdit ? <Button label={t("rewards.label.turnOn")} busy={busy !== null} onPress={() => void form.turnOn()} /> : null}
          <ErrorLine text={error?.text ?? null} />
        </View>
      </PlainCard>
    );
  }

  const owed = Math.max(0, stats.cards_filled - stats.rewards_given);
  return (
    <>
      <PlainCard
        title={t(saved.enabled ? "rewards.onTitle" : "rewards.offTitle")}
        sub={
          <View accessibilityLiveRegion="polite" style={styles.state}>
            <Text role="small" tone="muted">
              {t(saved.enabled ? "rewards.onSub" : "rewards.offSub")}
            </Text>
            {!saved.enabled && owed > 0 ? <Text role="label">{t("rewards.owed", { count: owed })}</Text> : null}
          </View>
        }
        right={canEdit ? <Switch on={saved.enabled} pending={busy !== null} label={t("rewards.switchLabel")} onPress={() => void form.flip()} /> : null}
      >
        <Under>
          {canEdit ? null : <RewardsNote text={t("rewards.viewer")} />}
          {error?.on === "switch" ? <ErrorLine text={error.text} /> : null}
          {form.justOn && saved.enabled ? <RewardsNote live text={t("rewards.justOn")} action={<Pill label={t("rewards.label.openQr")} onPress={onQr} />} /> : null}
        </Under>
      </PlainCard>
      <StatGrid
        stats={[
          { label: t("rewards.label.members"), value: count(stats.members), note: t("rewards.membersNote") },
          { label: t("rewards.label.visits"), value: count(stats.visits), note: t("rewards.visitsNote") },
          { label: t("rewards.label.filled"), value: count(stats.cards_filled), note: t("rewards.filledNote") },
          { label: t("rewards.label.given"), value: count(stats.rewards_given), note: t("rewards.givenNote") },
        ]}
      />
      <PlainCard title={t("rewards.label.card")} sub={t("rewards.settingsSub")}>
        <FreeRow style={styles.settings}>{body}</FreeRow>
      </PlainCard>
      <MembersCard placeId={placeId} t={t} lng={lng} onQr={onQr} />
    </>
  );
}

/** What sits under the switch, with its space only while there is something. */
/** Loyalty › Preview (the web's CardPreview, MESITA-8038): the saved card as
 *  a guest sees it, with the way to change it. A card never saved has nothing
 *  to show yet. */
export function CardPreview({ rewards, t, onStamps }: { rewards: Rewards; t: BusinessT; onStamps: () => void }) {
  const { place, settings } = rewards;
  return (
    <PlainCard title={t("tabs.label.rewardsPreview")} sub={t("tabs.line.rewardsPreview")}>
      <View style={styles.previewPage}>
        {settings.saved ? (
          <Preview name={place.name} photo={place.photo ?? null} total={settings.visits_to_fill} line={settings.reward_line} t={t} />
        ) : (
          <Text role="small" tone="muted" style={styles.previewNone}>
            {t("rewards.previewNone")}
          </Text>
        )}
        <Pill label={t(settings.saved ? "rewards.label.changeInStamps" : "rewards.label.turnOn")} onPress={onStamps} />
      </View>
    </PlainCard>
  );
}

function Under({ children }: { children: (ReactNode | null)[] }) {
  return children.some(Boolean) ? <View style={styles.under}>{children}</View> : null;
}

function Preview({ name, photo, total, line, t }: { name: string; photo: string | null; total: number; line: string | null; t: BusinessT }) {
  return (
    <View style={styles.preview}>
      {/* The system's RewardCard. */}
      <View style={styles.card}>
        <Text role="boxTitle">{name}</Text>
        <RewardPicture photo={photo} total={total} filled={SHOWN} label={t("rewards.previewAlt", { n: SHOWN, total })} />
        <View>
          <Text role="cardTitle" style={styles.num}>
            {t("rewards.progress", { n: SHOWN, total })}
          </Text>
          {line ? (
            <Text role="small" tone="muted">
              {line}
            </Text>
          ) : null}
        </View>
      </View>
      <Text role="voucherNote" tone="muted">
        {t("rewards.preview", { n: SHOWN })}
      </Text>
    </View>
  );
}

function Fields({ draft, disabled, onEdit, rule, t }: { draft: RewardsDraft; disabled: boolean; onEdit: (next: { visits?: number; line?: string }) => void; rule: boolean; t: BusinessT }) {
  return (
    <>
      <View style={styles.group}>
        <Text role="cardTitle">{t("rewards.numberTitle")}</Text>
        {/* The system's ChoiceBoxes. */}
        <View accessibilityRole="radiogroup" accessibilityLabel={t("rewards.numberTitle")} style={styles.boxes}>
          {VISITS_TO_FILL.map((n) => {
            const on = n === draft.visits;
            return (
              <Pressable
                key={n}
                accessibilityRole="radio"
                accessibilityLabel={String(n)}
                accessibilityState={{ checked: on, disabled }}
                disabled={disabled}
                onPress={() => onEdit({ visits: n })}
                style={({ pressed }) => [styles.choice, on && styles.chosen, pressed && pressedStyle]}
              >
                <Text role="bidFigure" tone={disabled && !on ? "muted" : "ink"}>
                  {n}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {rule ? (
          <Text role="voucherNote" tone="muted">
            {t("rewards.numberRule")}
          </Text>
        ) : null}
      </View>
      <View style={styles.group}>
        <Field
          label={t("rewards.rewardTitle")}
          value={draft.line}
          maxLength={REWARD_LINE_MAX}
          editable={!disabled}
          placeholder={t("rewards.rewardPlaceholder")}
          accessibilityHint={t("rewards.rewardHint")}
          onChangeText={(line) => onEdit({ line })}
        />
        <View style={styles.hint}>
          <Text role="voucherNote" tone="muted" style={styles.shrink}>
            {t("rewards.rewardHint")}
          </Text>
          <Text role="voucherNote" tone="muted" style={styles.num}>
            {t("rewards.chars", { n: draft.line.length, max: REWARD_LINE_MAX })}
          </Text>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  previewPage: { alignItems: "center", gap: space.lg, padding: space.lg },
  previewNone: { textAlign: "center" },
  body: { gap: space.xl, paddingHorizontal: space.lg, paddingBottom: space.lg },
  settings: { gap: space.xl },
  state: { gap: space.xs },
  under: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.lg },
  preview: { gap: space.sm },
  card: { gap: space.md, padding: space.lg, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.paper, boxShadow: shadow.rest },
  num: { fontVariant: ["tabular-nums"] },
  group: { gap: space.sm },
  boxes: { flexDirection: "row", gap: space.sm },
  choice: { flex: 1, minHeight: 64, alignItems: "center", justifyContent: "center", borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  chosen: { borderWidth: 2, borderColor: colors.ink },
  hint: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: space.lg },
  shrink: { flexShrink: 1 },
});
