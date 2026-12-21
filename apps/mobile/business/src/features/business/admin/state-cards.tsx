import { Linking, Pressable, StyleSheet, View } from "react-native";

import { ReadField } from "@/components/read-field";
import { SectionCard } from "@/components/section-card";
import { Text } from "@/components/text";
import { moneyPlaceStates, ownedChip, ownedState, PLACE_STATE_ROWS, type PlaceStateKey, type StripeState } from "@/generated/shared/lib/place-states";
import { moneyState, type MoneySettings } from "@/generated/shared/money-state";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

import type { AdminPlace } from "./api";
import { usePlaceStateReads, type Read } from "./state-reads";

// ADMIN's read-only cards (MESITA-6393), ports of web-business
// components/place-manage/sections: ScoresCard, the one States list
// (StateRows.tsx and PlaceStateRows.tsx, MESITA-7539) and FoursquareCard.
// Place States' rules are the generated place-states.ts and money-state.ts,
// never retyped; the rest is a cited port of each card. A fact the payload
// does not carry reads "?", never a false no.

type Tri = boolean | "unknown";

/** state-vocabulary.ts stateBoolChip: loading and unknown stay distinct. */
function boolChip(value: Tri | "loading"): string {
  if (value === "loading") return "…";
  if (value === "unknown") return "?";
  return value ? "true" : "false";
}

/** state-vocabulary.ts premierTierChip: boost_tier 0 · 1 · 2 reads Off · Pro · Max. */
const TIERS = ["Off", "Pro", "Max"] as const;
const premierChip = (tier: number | null | undefined) => (tier == null ? "?" : (TIERS[tier] ?? "?"));

const has = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const row = (place: AdminPlace) => place as Record<string, unknown>;

const utc = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};
const shortDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
};

/** StateCard.tsx StateRow: the name, its line, and the chip on the right. */
function StateRow({ name, on, chip, detail }: { name: string; on: boolean; chip: string; detail: string }) {
  return (
    <View style={styles.stateRow}>
      <View style={styles.stateWords}>
        <Text role="label">{name}</Text>
        <Text role="small" tone="muted">
          {detail}
        </Text>
      </View>
      <View style={styles.chip} accessibilityLabel={`${name}: ${chip}`}>
        <Text role="status" tone={on ? "ink" : "muted"}>
          {chip}
        </Text>
      </View>
    </View>
  );
}

type ScoreRow = { label: string; value: string; detail: string; href?: string | null };
type Scores = { context: string; headline: string; rows: ScoreRow[] };

function readScores(raw: unknown): Scores | null {
  if (!raw || typeof raw !== "object") return null;
  const card = raw as Scores;
  if (typeof card.headline !== "string" || !Array.isArray(card.rows)) return null;
  return card;
}

/** ScoresCard.tsx: business-place-get's staff-only Scores; nothing when absent. */
export function ScoresCard({ place }: { place: AdminPlace }) {
  const scores = readScores(place.scores);
  if (!scores) return null;
  return (
    <SectionCard icon="gauge" title="Scores" subtitle={scores.context}>
      <Text role="small">{scores.headline}</Text>
      <View>
        {scores.rows.map((r) => (
          <View key={r.label} style={styles.scoreRow}>
            <View style={styles.between}>
              <Text role="label">{r.label}</Text>
              <Text role="small" style={styles.nums}>
                {r.value}
              </Text>
            </View>
            <Text role="small" tone="muted">
              {r.detail}
            </Text>
            {r.href ? <OutLink href={r.href} label="View on Foursquare ↗" /> : null}
          </View>
        ))}
      </View>
    </SectionCard>
  );
}

function OutLink({ href, label }: { href: string; label: string }) {
  return (
    <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void Linking.openURL(href).catch(() => undefined)} style={({ pressed }) => [styles.link, pressed && pressedStyle]}>
      <Text role="label" style={styles.underline}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The profile's rows of the one States list (web StateRows.tsx
 *  ProfileStateRows): Building · Pulsing · Rebuilding · Built · Premier ·
 *  Disabled. */
function ProfileStateRows({ place }: { place: AdminPlace }) {
  const placeState = typeof place.state === "string" && place.state !== "" ? place.state : null;
  const listed: Tri = placeState ? placeState === "active" : typeof place.listed === "boolean" ? place.listed : "unknown";
  const disabled: Tri = listed === "unknown" ? "unknown" : !listed;

  const building: Tri = placeState ? placeState === "building" : "unknown";
  const buildingDetail =
    building === "unknown" ? "Couldn't read the place's state." : building ? "The first build is running; guests can't see the place yet." : "The first build ended.";
  const rebuilding = place.content_state === "generating";
  const rebuildingDetail = rebuilding ? "A Rebuild is running. Nothing is saved until it finishes." : "No run is in progress.";
  const disabledDetail =
    disabled === "unknown"
      ? "Couldn't read the place's state."
      : placeState === "active"
        ? "Guests can see the place."
        : placeState
          ? `Guests cannot see the place (${placeState}).`
          : "No state on the row.";

  const biz = place.business_state ?? null;
  const operating: Tri = biz === null ? "unknown" : biz === "OPERATIONAL";
  const seen = place.business_state_at ? shortDay(place.business_state_at) : null;
  const at = seen ? ` (seen ${seen})` : "";
  const operatingDetail =
    biz === null
      ? "Google has not reported a business status for this listing yet."
      : biz === "OPERATIONAL"
        ? `Open and trading${at}. Pulse can refresh this from Google.`
        : biz === "CLOSED_TEMPORARILY"
          ? `Temporary close${at} — a refurb or a seasonal break.`
          : `Permanently closed${at}. Inactive.`;
  const pulsingOff = biz !== null && biz !== "OPERATIONAL" ? " Pulsing off disables the place on Mesita." : "";

  const enriched = typeof place.enriched === "boolean" ? place.enriched : has(place.enriched_at);
  const enrichedAt = has(place.enriched_at) ? (place.enriched_at ?? "").slice(0, 10) : null;
  const enrichedDetail = enriched
    ? `A build completed${enrichedAt ? ` ${enrichedAt}.` : "."}`
    : "No build has completed: the place shows its quick profile. Rebuild runs it again.";

  const tier = typeof place.boost_tier === "number" ? place.boost_tier : null;
  const premier: Tri = tier == null ? "unknown" : tier > 0;
  const premierDetail =
    premier === "unknown"
      ? "Couldn't read the Premier tier."
      : premier
        ? `Premier ${premierChip(tier)}: guests pay for its visibility and see its Premier tag. Payers are on the Premier view.`
        : "Not Premier. Guests make a place Premier from its ⋯ menu.";

  return (
    <>
      <StateRow name="Building" on={building === true} chip={boolChip(building)} detail={buildingDetail} />
      <StateRow name="Pulsing" on={operating === true} chip={boolChip(operating)} detail={operatingDetail + pulsingOff} />
      <StateRow name="Rebuilding" on={rebuilding} chip={boolChip(rebuilding)} detail={rebuildingDetail} />
      <StateRow name="Built" on={enriched} chip={boolChip(enriched)} detail={enrichedDetail} />
      <StateRow name="Premier" on={premier === true} chip={premierChip(tier)} detail={premierDetail} />
      <StateRow name="Disabled" on={disabled === true} chip={boolChip(disabled)} detail={disabledDetail} />
    </>
  );
}

const rowName = (key: PlaceStateKey): string => PLACE_STATE_ROWS.find((r) => r.key === key)?.label ?? key;

/** PlaceStateRows.tsx STRIPE_DETAIL. */
export const STRIPE_DETAIL: Record<StripeState, string> = {
  None: "No Stripe account yet. Pay Bill and Vouchers need one.",
  Onboarding: "Account started; the owner hasn't finished Stripe's form.",
  "In review": "Form done; Stripe is verifying the account.",
  Connected: "Takes cards and pays out to the bank.",
  "Action needed": "Takes cards; Stripe wants more details by a deadline.",
  "Payouts paused": "Takes cards; Stripe holds payouts until the bank account is fixed.",
  Restricted: "Stripe switched the account off.",
  "New owner": "The place changed owner; the new owner keeps this account or connects theirs.",
};

/** PlaceStateRows.tsx VOUCHERS_PAUSED: why a voucher switched on is still not on sale. */
export const VOUCHERS_PAUSED: Record<string, string> = {
  stripe: "Switched on, but the Stripe Account does not take cards yet.",
  paused: "Mesita paused voucher sales for every place.",
  no_line: "Switched on, but the place has no balance limit yet.",
  limit: "Switched on, but the balance limit is full.",
  new_owner: "Switched on, but the new owner has not accepted the Commerce terms.",
  guarantor: "Switched on, but Mesita is waiting for the guarantor.",
};

/** The business's rows of the one States list (web PlaceStateRows.tsx,
 *  MESITA-7539): Owned · Stripe Account · Commerce account · Reservations ·
 *  Pay Bill · Pay Bill by card · Small voucher · Big voucher · Bids. Each
 *  money row is On only when a guest can use it now, and its line says what
 *  stops it. `bidsLive`: Mesita's `bids` flag. */
function PlaceStateRows({ place, lng, bidsLive }: { place: AdminPlace; lng: string; bidsLive: boolean }) {
  const { owner, claims, payments } = usePlaceStateReads(place.id, lng);
  const chipOf = <T,>(v: Read<T>, chip: string) => (v === undefined ? "…" : v === null ? "?" : chip);

  // An owner seat wins over a pending claim, so the claims read matters only without one.
  const ownedRead: Read<true> = owner ? true : owner === null || claims === null ? null : owner === undefined || claims === undefined ? undefined : true;
  const owned = ownedChip(ownedState(Boolean(owner), (claims ?? 0) > 0));
  const ownedDetail =
    ownedRead === undefined
      ? "Reading who runs this place…"
      : ownedRead === null
        ? "Couldn't read who runs this place."
        : owner
          ? `Claimed and verified: ${owner.name ?? owner.email ?? "an owner"} owns it.`
          : owned.chip === "Claim pending"
            ? "Someone asked to claim this place; Mesita hasn't decided yet."
            : "Nobody has claimed and verified this place.";

  const p = payments ?? null;
  const account = p?.account ?? null;
  const settings = p ? (p.settings as MoneySettings) : null;
  const m = moneyPlaceStates({
    account,
    settings,
    contract: p?.contract ?? null,
    reservations: typeof place.reservations_enabled === "boolean" ? place.reservations_enabled : null,
  });
  const money = (chip: string) => chipOf(payments, chip);
  const onOff = (on: boolean) => money(on ? "On" : "Off");
  // What a guest can do here now, by the same rule every guest screen reads.
  const state = settings ? moneyState(settings, account ? { charges_enabled: account.charges_enabled } : null, null) : null;
  const charges = account?.charges_enabled === true;

  const payOff = settings?.admin_pay_off === true ? "Mesita paused Pay Bill here." : settings?.cash_payments === false ? "The owner switched Pay Bill off." : null;
  const payOn = settings != null && !payOff;
  const card = payOn && state?.pay === "card";
  const cardWhy = !payOn ? "Pay Bill is off, so no bill is opened." : !charges ? "The Stripe Account does not take cards yet." : "The owner switched card payments off.";

  const voucher = (key: "voucher_200" | "voucher_5000") => {
    const switched = settings?.[key] === true;
    const selling = switched && state?.sell.includes(key) === true && p?.onSale !== false;
    const why = !switched
      ? "The owner has it switched off."
      : settings?.admin_vouchers_off
        ? "Mesita paused voucher sales here."
        : settings?.prepayments === false || settings?.stripe_payments === false
          ? "The owner switched selling off."
          : !charges
            ? "Switched on, but the Stripe Account does not take cards yet."
            : (VOUCHERS_PAUSED[p?.paused ?? ""] ?? "Switched on, but not on sale.");
    return { on: selling, detail: selling ? "Guests can buy it here now." : why };
  };
  const small = voucher("voucher_200");
  const big = voucher("voucher_5000");

  // Bids: the owner's switch, under Mesita's launch switch.
  const takesBids = p?.settings.bids !== false;
  const bidsOn = settings != null && bidsLive && takesBids;
  const read = (detail: string) => (payments === null ? "Couldn't read the place's payments." : detail);

  return (
    <>
      <StateRow name={rowName("owned")} on={owned.on} chip={chipOf(ownedRead, owned.chip)} detail={ownedDetail} />
      <StateRow name={rowName("stripe")} on={m.stripe.on} chip={money(m.stripe.chip)} detail={read(STRIPE_DETAIL[m.stripe.chip as StripeState] ?? "")} />
      <StateRow name="Commerce account" on={m.loyaltyCardsContract.on} chip={money(m.loyaltyCardsContract.chip)} detail={read("The owner's agreement with Mesita to sell credit. Separate from Stripe.")} />
      <StateRow name={rowName("reservations")} on={m.reservations.on} chip={m.reservations.chip} detail="Guests ask for a table on Mesita. The switch is on Profile › Reservations." />
      <StateRow
        name={rowName("cashPayments")}
        on={payOn}
        chip={onOff(payOn)}
        detail={read(payOff ?? "Guests pay the bill here with their credit. What credit does not cover is paid at the table, in cash or on the place's own terminal.")}
      />
      <StateRow name="Pay Bill by card" on={card} chip={onOff(card)} detail={read(card ? "A guest's saved card can pay what credit does not cover, through Mesita." : cardWhy)} />
      <StateRow name="Small voucher" on={small.on} chip={onOff(small.on)} detail={read(small.detail)} />
      <StateRow name="Big voucher" on={big.on} chip={onOff(big.on)} detail={read(big.detail)} />
      <StateRow
        name="Bids"
        on={bidsOn}
        chip={onOff(bidsOn)}
        detail={read(!bidsLive ? "Mesita has bids off for every place." : takesBids ? "Guests can bid for a table here." : "The owner switched Take bids off.")}
      />
    </>
  );
}

/** Admin › States › List (MESITA-7539, Pato 2026-12-20: "i don't want two
 *  different lists. only one list"): the profile's states, then the
 *  business's, in one card. Links Found is gone (the links are on Profile ›
 *  Links). */
export function StatesCard({ place, lng, bidsLive }: { place: AdminPlace; lng: string; bidsLive: boolean }) {
  return (
    <SectionCard icon="check-circle-2" title="States">
      <View>
        <ProfileStateRows place={place} />
        <PlaceStateRows place={place} lng={lng} bidsLive={bidsLive} />
      </View>
    </SectionCard>
  );
}

type Foursquare = { popularity?: number; rating?: number; stats?: { total_ratings?: number; total_tips?: number; total_photos?: number } };

/** FoursquareCard.tsx: the popularity score leads; rating, tips and photos under it. */
export function FoursquareCard({ place }: { place: AdminPlace }) {
  const p = row(place);
  const url = typeof p.foursquare_url === "string" ? p.foursquare_url : null;
  const d = place.foursquare_details && typeof place.foursquare_details === "object" ? (place.foursquare_details as Foursquare) : null;
  const at = typeof p.foursquare_details_at === "string" ? p.foursquare_details_at : null;
  const rating = typeof d?.rating === "number" ? `Foursquare users rate it ${d.rating} / 10${d.stats?.total_ratings ? ` (${d.stats.total_ratings} ratings)` : ""}. ` : "";
  const stats = d?.stats ? `${d.stats.total_tips ?? 0} tips · ${d.stats.total_photos ?? 0} photos.` : "";
  return (
    <SectionCard icon="map-pin" title="Foursquare" subtitle={url ? (at ? `Read ${utc(at)}.` : "Linked; details not read yet.") : "Not linked to Foursquare yet."}>
      {typeof d?.popularity === "number" ? (
        <ReadField label="Popularity" boxed={false}>
          <Text role="statValue" style={styles.nums}>
            {d.popularity.toFixed(3)}
          </Text>
          <Text role="caption" tone="muted">
            0 to 1, from real visits, against places nearby. Boosts Discovery&apos;s Popularity.
          </Text>
        </ReadField>
      ) : null}
      {rating || stats ? (
        <Text role="caption" tone="muted">
          {rating}
          {stats}
        </Text>
      ) : null}
      {url ? <OutLink href={url} label="Open on Foursquare" /> : null}
      {url && !d ? (
        <Text role="caption" tone="muted">
          A Deep Update reads the details.
        </Text>
      ) : null}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  stateRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.lg, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  stateWords: { flex: 1, minWidth: 0, gap: 4 },
  chip: { borderRadius: radius.full, backgroundColor: colors.fill, paddingHorizontal: space.md, paddingVertical: space.xs },
  scoreRow: { gap: 2, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  between: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.md },
  nums: { fontVariant: ["tabular-nums"] },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  underline: { textDecorationLine: "underline" },
});
