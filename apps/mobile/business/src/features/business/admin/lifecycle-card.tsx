import { StyleSheet, View } from "react-native";

import { SectionCard } from "@/components/section-card";
import { Text } from "@/components/text";
import { STRIPE_LINE as STRIPE_DETAIL, VOUCHERS_STOPPED as VOUCHERS_PAUSED } from "@/generated/shared/lib/place-boxes";
import { moneyPlaceStates, ownedState, type StripeState } from "@/generated/shared/lib/place-states";
import type { MoneySettings } from "@/generated/shared/money-state";
import { businessColors as colors, radius, space } from "@/theme";

import type { AdminPlace } from "./api";
import { usePlaceStateReads, type Read } from "./state-reads";

// Admin › States › Lifecycle (web LifecycleCards.tsx, MESITA-7564): the
// same facts as the List, drawn as roads: each road's steps in order, the
// step this place is on in ink, and the states off the road (pauses, exits)
// under it. Read-only. The roads follow docs/diagrams/place.mmd and
// commerce-account.mmd. The whole life starts at Live (MESITA-7574):
// Building is off the road, and Rebuilding is lit beside the step a live
// place is on. A road still reading says "…", one that failed "?", and
// neither marks a step: never a false place on the road. The phone draws
// each road down, as the web does below `lg`.

type Step = { key: string; label: string; line: string };

/** Where the place is on a road: a step's key, or still reading, or unknown. */
type Now = string | "reading" | "failed";

const nowOf = <T,>(read: Read<T>, key: (v: T) => string): Now => (read === undefined ? "reading" : read === null ? "failed" : key(read));

const LIFE: Step[] = [
  { key: "live", label: "Live", line: "Guests see it." },
  { key: "owned", label: "Owned", line: "Someone proved they run it." },
  { key: "signed", label: "Signed", line: "The owner accepted the Partner agreement." },
  { key: "stripe", label: "Stripe connected", line: "It takes cards and is paid out." },
  { key: "selling", label: "Selling", line: "Guests buy its vouchers." },
];
const LIFE_SIDE: Step[] = [
  { key: "rebuilding", label: "Build running", line: "A build runs; the place stays live and changes when it ends." },
  { key: "building", label: "New", line: "Its first build runs, hidden; it goes Live when it ends." },
  { key: "disabled", label: "Hidden", line: "Google said it closed, or a person hid it." },
  { key: "closed", label: "Closed", line: "Mesita closed it: hidden, sells nothing. Reads Hidden here." },
  { key: "deleted", label: "Deleted", line: "Removed for good; only a place that never signed." },
];

const OWNERSHIP: Step[] = [
  { key: "unclaimed", label: "Unclaimed", line: "Nobody has claimed it." },
  { key: "pending", label: "Claim pending", line: "Someone asked; Mesita decides." },
  { key: "owned", label: "Owned", line: "Claimed and verified." },
];

const STRIPE: Step[] = (["None", "Onboarding", "In review", "Connected"] as StripeState[]).map((s) => ({ key: s, label: s, line: STRIPE_DETAIL[s] }));
const STRIPE_SIDE: Step[] = (["Action needed", "Payouts paused", "Restricted", "New owner"] as StripeState[]).map((s) => ({ key: s, label: s, line: STRIPE_DETAIL[s] }));

const COMMERCE: Step[] = [
  { key: "unsigned", label: "None", line: "No Merchant account: the owner has not signed." },
  { key: "signed", label: "Setup", line: "Signed. Stripe, Prepaid capacity or a voucher is still missing." },
  { key: "selling", label: "Selling", line: "Guests can buy its credit." },
];
const COMMERCE_SIDE: Step[] = [
  { key: "paused", label: "Blocked", line: "It is set up and something stops the sale: a new owner, the guarantor, Mesita or a full Prepaid capacity." },
  { key: "terminated", label: "Terminated", line: "Ended for good; built and off until the contract text is published." },
];

const PREMIER: Step[] = [
  { key: "off", label: "Free", line: "Ranked like any place." },
  { key: "on", label: "Premier", line: "A year of Premier: guests see its tag." },
];

/** The place's roads, from the place row and the three reads the List uses. */
export function LifecycleCard({ place, lng }: { place: AdminPlace; lng: string }) {
  const { owner, claims, payments } = usePlaceStateReads(place.id, lng);

  const state = typeof place.state === "string" && place.state !== "" ? place.state : null;
  const profileNow: Now = state === null ? "failed" : state === "building" ? "building" : state === "active" ? "live" : state === "archived" ? "deleted" : "disabled";
  const rebuilding = place.content_state === "generating";

  const ownedRead: Read<"owned" | "pending" | "unclaimed"> =
    owner === null || (owner === false && claims === null)
      ? null
      : owner === undefined || (owner === false && claims === undefined)
        ? undefined
        : ownedState(Boolean(owner), (claims ?? 0) > 0);
  const ownershipNow = nowOf(ownedRead, (v) => v);

  const p = payments;
  const m = p ? moneyPlaceStates({ account: p.account, settings: p.settings as MoneySettings, contract: p.contract, reservations: null }) : null;
  const stripeNow = nowOf(p, () => m?.stripe.chip ?? "failed");
  const signed = p?.contract.signed === true;
  const selling = p?.onSale === true;
  // Paused: signed and taking cards once, and something now stops the sale.
  const paused = signed && !selling && ["new_owner", "guarantor", "paused", "limit"].includes(p?.paused ?? "");
  const commerceNow = nowOf(p, () => (paused ? "paused" : selling ? "selling" : signed ? "signed" : "unsigned"));
  const commerceWhy = p && signed && !selling ? (VOUCHERS_PAUSED[p.paused ?? ""] ?? "Signed, and not selling yet.") : null;

  const premierTier = typeof place.boost_tier === "number" ? place.boost_tier : null;
  const premierNow: Now = premierTier == null ? "failed" : premierTier > 0 ? "on" : "off";

  // The whole life: the furthest step reached with every step before it.
  const reached = [state === "active", ownedRead === "owned", signed, m?.stripe.on === true, selling];
  const firstMissing = reached.findIndex((r) => !r);
  const furthest = firstMissing === -1 ? LIFE.length - 1 : firstMissing - 1;
  const lifeNow: Now = profileNow !== "live" ? profileNow : furthest < 0 ? "failed" : LIFE[furthest].key;

  return (
    <SectionCard title="Lifecycle" subtitle="Each road a place travels, in order. The black step is where this place is now; the states off the road sit under it.">
      <View>
        <Road title="The whole life" steps={LIFE} side={LIFE_SIDE} now={lifeNow} also={rebuilding && state === "active" ? "rebuilding" : null} />
        <Road title="Owner" steps={OWNERSHIP} now={ownershipNow} />
        <Road title="Stripe Account" steps={STRIPE} side={STRIPE_SIDE} now={stripeNow} />
        <Road title="Commerce" steps={COMMERCE} side={COMMERCE_SIDE} now={commerceNow} note={commerceWhy} />
        <Road title="Premier" steps={PREMIER} now={premierNow} last />
      </View>
    </SectionCard>
  );
}

/** One road: its steps down the card, the step the place is on in ink with a
 *  ring, the ones behind it filled, the ones ahead hollow. `also`: a side
 *  state that holds at the same time (a Rebuild runs on a live place). */
function Road({
  title,
  steps,
  side = [],
  now,
  also = null,
  note = null,
  last = false,
}: {
  title: string;
  steps: Step[];
  side?: Step[];
  now: Now;
  also?: string | null;
  note?: string | null;
  last?: boolean;
}) {
  const at = steps.findIndex((s) => s.key === now);
  const offRoad = side.find((s) => s.key === now);
  const chip = now === "reading" ? "…" : now === "failed" ? "?" : ([...steps, ...side].find((s) => s.key === now)?.label ?? "?");
  return (
    <View style={[styles.road, last && styles.roadLast]}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text role="strong">{title}</Text>
          {note ? (
            <Text role="small" tone="muted">
              {note}
            </Text>
          ) : null}
        </View>
        <View style={styles.nowChip} accessibilityLabel={`${title}: ${chip}`}>
          <Text role="status" tone="onInk">
            {chip}
          </Text>
        </View>
      </View>
      <View accessibilityLabel={title}>
        {steps.map((s, i) => {
          const current = i === at;
          const behind = at >= 0 && i < at;
          const end = i === steps.length - 1;
          return (
            <View key={s.key} style={[styles.step, end && styles.stepEnd]} accessibilityLabel={`${s.label}${current ? " (now)" : ""}`}>
              {!end ? <View style={[styles.rail, { backgroundColor: behind ? colors.ink : colors.border }]} /> : null}
              <View style={[styles.dot, current ? styles.dotNow : behind ? styles.dotBehind : styles.dotAhead]}>
                <Text role="counter" tone={current || behind ? "onInk" : "muted"}>
                  {i + 1}
                </Text>
              </View>
              <View style={styles.flex}>
                <Text role="label" tone={current || behind ? "ink" : "muted"}>
                  {s.label}
                </Text>
                <Text role="caption" tone="muted">
                  {s.line}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
      {side.length > 0 ? (
        <View style={styles.side} accessibilityLabel={`${title}: off the road`}>
          {side.map((s) => {
            const on = s.key === offRoad?.key || s.key === also;
            return (
              <View key={s.key} style={[styles.sideChip, on ? styles.sideOn : styles.sideOff]} accessibilityLabel={`${s.label}${on ? " (now)" : ""}: ${s.line}`}>
                <Text role="counter" tone={on ? "onInk" : "muted"}>
                  {s.label}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const DOT = 24;

const styles = StyleSheet.create({
  road: { gap: space.md, paddingVertical: space.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  roadLast: { borderBottomWidth: 0, paddingBottom: 0 },
  head: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.md },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  nowChip: { borderRadius: radius.full, backgroundColor: colors.ink, paddingHorizontal: space.md, paddingVertical: space.xs },
  step: { flexDirection: "row", gap: space.md, paddingBottom: space.lg },
  stepEnd: { paddingBottom: 0 },
  rail: { position: "absolute", top: DOT, bottom: 0, left: DOT / 2 - 1, width: 2 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, alignItems: "center", justifyContent: "center" },
  dotNow: { backgroundColor: colors.ink, borderWidth: 3, borderColor: colors.fill },
  dotBehind: { backgroundColor: colors.ink },
  dotAhead: { backgroundColor: colors.paper, borderWidth: 2, borderColor: colors.border },
  side: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  sideChip: { borderRadius: radius.full, paddingHorizontal: space.md, paddingVertical: space.xs },
  sideOn: { backgroundColor: colors.ink },
  sideOff: { borderWidth: 1, borderStyle: "dashed", borderColor: colors.border },
});
