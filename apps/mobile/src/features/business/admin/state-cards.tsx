import { useQuery } from "@tanstack/react-query";
import { Linking, Pressable, StyleSheet, View } from "react-native";

import { ReadField } from "@/components/read-field";
import { SectionCard } from "@/components/section-card";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { moneyPlaceStates, ownedChip, ownedState, PLACE_STATE_ROWS, type PlaceStateKey, type StripeState } from "@/generated/shared/lib/place-states";
import type { MoneySettings } from "@/generated/shared/money-state";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

import { getTeam } from "../general/api";
import { getPayments } from "../payments/api";
import { getEnrichment, listVerifications, type AdminPlace } from "./api";

// ADMIN, PART II (MESITA-6393): the read-only state cards of web-business
// components/place-manage/sections, in the web's order: ScoresCard,
// StateCard (Profile States), PlaceStatesCard, LinksFoundCard and
// FoursquareCard. Place States' rules are the generated place-states.ts,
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
export function StateRow({ name, on, chip, detail }: { name: string; on: boolean; chip: string; detail: string }) {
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

/** StateCard.tsx: Created · Pulsing · Enriching · Enriched · Premier · Disabled. */
export function ProfileStatesCard({ place }: { place: AdminPlace }) {
  const { guestId } = useSession();
  // Enriching is the live run (the admin enrichment read, as on the web);
  // until it answers, or if it fails, the place row's content_state says it.
  const live = useQuery({ queryKey: ["business", "admin", "enrichment", guestId, place.id], queryFn: ({ signal }) => getEnrichment(place.id, signal) });
  const seeded: Tri = typeof place.seeded === "boolean" ? place.seeded : "unknown";
  const placeState = typeof place.state === "string" && place.state !== "" ? place.state : null;
  const listed: Tri = placeState ? placeState === "active" : typeof place.listed === "boolean" ? place.listed : "unknown";
  const disabled: Tri = listed === "unknown" ? "unknown" : !listed;

  const seededDetail =
    seeded === "unknown"
      ? "Couldn't read the identity spine."
      : seeded
        ? "Google's place id is on the row — the pipeline has something to start from."
        : "No google_place_id. Nothing can enrich this place until one lands.";
  const disabledDetail =
    disabled === "unknown"
      ? "Couldn't read the place's state."
      : placeState === "active"
        ? "Enabled — on every consumer surface, and in the discovery pool."
        : placeState
          ? `${placeState} — no guest surface resolves this place; the RLS policy stops the read.`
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

  // Either read saying a run is in flight is enough: the place row is read
  // again after every Special action, the live read once per open.
  const enriching = live.data?.content_state === "generating" || place.content_state === "generating";
  const enrichedFact = typeof place.enriched === "boolean" ? place.enriched : has(place.enriched_at);
  const enriched = enriching ? false : enrichedFact;
  const enrichedAt = has(place.enriched_at) ? (place.enriched_at ?? "").slice(0, 10) : null;
  const enrichedDetail = enriched
    ? `An Enrich run completed${enrichedAt ? ` ${enrichedAt}.` : "."}`
    : enriching
      ? "A run is in progress. The profile is written once, when it finishes."
      : "No Enrich run has completed — a Created profile is not enriched.";

  const tier = typeof place.boost_tier === "number" ? place.boost_tier : null;
  const premier: Tri = tier == null ? "unknown" : tier > 0;
  const premierDetail =
    premier === "unknown"
      ? "Couldn't read the Premier tier."
      : premier
        ? `Premier ${premierChip(tier)}: guests pay for its visibility and see it marked Premier. Payers are on the Premier view.`
        : "Not Premier. Guests make a place Premier from its ⋯ menu.";

  return (
    <SectionCard icon="check-circle-2" title="Profile States">
      <View>
        <StateRow name="Created" on={seeded === true} chip={boolChip(seeded)} detail={seededDetail} />
        <StateRow name="Pulsing" on={operating === true} chip={boolChip(operating)} detail={operatingDetail + pulsingOff} />
        <StateRow
          name="Enriching"
          on={enriching}
          chip={boolChip(enriching)}
          detail={enriching ? "A run is in progress. Nothing is saved until the profile is finished." : "No run is in progress."}
        />
        <StateRow name="Enriched" on={enriched} chip={boolChip(enriched)} detail={enrichedDetail} />
        <StateRow name="Premier" on={premier === true} chip={premierChip(tier)} detail={premierDetail} />
        <StateRow name="Disabled" on={disabled === true} chip={boolChip(disabled)} detail={disabledDetail} />
      </View>
    </SectionCard>
  );
}

const rowName = (key: PlaceStateKey): string => PLACE_STATE_ROWS.find((r) => r.key === key)?.label ?? key;

/** PlaceStatesCard.tsx STRIPE_DETAIL. */
const STRIPE_DETAIL: Record<StripeState, string> = {
  None: "No Stripe account yet. Pay Bill and Vouchers need one.",
  Onboarding: "Account started; the owner hasn't finished Stripe's form.",
  "In review": "Form done; Stripe is verifying the account.",
  Connected: "Takes cards and pays out to the bank.",
  "Action needed": "Takes cards; Stripe wants more details by a deadline.",
  "Payouts paused": "Takes cards; Stripe holds payouts until the bank account is fixed.",
  Restricted: "Stripe switched the account off.",
};

/** PlaceStatesCard.tsx: what the business decides, read-only. The owner,
 *  the claims waiting and the Payments read, each "…" while reading and "?"
 *  when it failed. */
export function PlaceStatesCard({ place, lng }: { place: AdminPlace; lng: string }) {
  const { guestId } = useSession();
  // The same keys as Team, Verification and Payments, so one read serves both.
  const team = useQuery({ queryKey: ["business", "team", guestId, place.id], queryFn: ({ signal }) => getTeam(place.id, signal) });
  const claims = useQuery({ queryKey: ["business", "verifications", guestId, place.id], queryFn: ({ signal }) => listVerifications(place.id, signal) });
  const payments = useQuery({ queryKey: ["business", "payments", guestId, place.id, lng], queryFn: ({ signal }) => getPayments(place.id, lng, signal) });

  const read = (q: { isPending: boolean; isError: boolean }, chip: string) => (q.isPending ? "…" : q.isError ? "?" : chip);

  const owner = team.data?.members.find((m) => m.role === "owner" && m.live) ?? null;
  const ownedChipState = ownedChip(ownedState(owner !== null, (claims.data?.length ?? 0) > 0));
  // An owner seat wins over a pending claim, so the claims read matters only without one.
  const ownedChipText = owner ? ownedChipState.chip : team.isError || claims.isError ? "?" : team.isPending || claims.isPending ? "…" : ownedChipState.chip;
  const ownedDetail =
    ownedChipText === "…"
      ? "Reading who runs this place…"
      : ownedChipText === "?"
        ? "Couldn't read who runs this place."
        : owner
          ? `Claimed and verified: ${owner.name ?? owner.email ?? "an owner"} owns it.`
          : ownedChipState.chip === "Claim pending"
            ? "Someone asked to claim this place; Mesita hasn't decided yet."
            : "Nobody has claimed and verified this place.";

  const p = payments.data ?? null;
  const m = moneyPlaceStates({
    account: p?.account ?? null,
    settings: p ? (p.settings as MoneySettings) : null,
    contract: p?.contract ?? null,
    reservations: typeof place.reservations_enabled === "boolean" ? place.reservations_enabled : null,
  });
  const money = (chip: string) => read(payments, chip);

  return (
    <SectionCard icon="store" title="Place States">
      <View>
        <StateRow name={rowName("owned")} on={owner !== null} chip={ownedChipText} detail={ownedDetail} />
        <StateRow
          name={rowName("stripe")}
          on={m.stripe.on}
          chip={money(m.stripe.chip)}
          detail={payments.isError ? "Couldn't read the Stripe Account." : (STRIPE_DETAIL[m.stripe.chip as StripeState] ?? "")}
        />
        <StateRow name={rowName("reservations")} on={m.reservations.on} chip={m.reservations.chip} detail="Takes bookings through Mesita. Staff switch it in Settings." />
        <StateRow
          name={rowName("loyaltyCardsContract")}
          on={m.loyaltyCardsContract.on}
          chip={money(m.loyaltyCardsContract.chip)}
          detail="The owner's agreement with Mesita to sell credits (vouchers). Separate from Stripe."
        />
        <StateRow
          name={rowName("cashPayments")}
          on={m.cashPayments.on}
          chip={money(m.cashPayments.chip)}
          detail="Guests pay their bill here with Mesita. Needs the owner's switch on and Mesita not pausing it."
        />
        <StateRow
          name={rowName("mesitaPrepayments")}
          on={m.mesitaPrepayments.on}
          chip={money(m.mesitaPrepayments.chip)}
          detail="Guests can buy vouchers here now. Needs a voucher switched on and the Stripe Account taking cards."
        />
      </View>
    </SectionCard>
  );
}

/** LinksFoundCard.tsx: one row per source; absent from the payload is unknown. */
export function LinksFoundCard({ place }: { place: AdminPlace }) {
  const p = row(place);
  const link = (key: string): boolean | undefined => (p[key] === undefined ? undefined : has(p[key]));
  const flag = (v: boolean | null | undefined) => (typeof v === "boolean" ? v : undefined);
  const fsq = p.foursquare_place_id === undefined && p.foursquare_url === undefined ? undefined : has(p.foursquare_place_id) || has(p.foursquare_url);
  const rows: { name: string; found: boolean | undefined; what: string }[] = [
    { name: "Google", found: flag(place.google_found), what: "The Google listing" },
    { name: "Instagram", found: flag(place.instagram_found), what: "The Instagram account" },
    { name: "Facebook", found: flag(place.facebook_found), what: "The Facebook page" },
    { name: "Foursquare", found: fsq, what: "The Foursquare place" },
    { name: "Uber Eats", found: link("uber_eats_url"), what: "The Uber Eats store" },
    { name: "OpenTable", found: link("opentable_url"), what: "The OpenTable page" },
    { name: "Website", found: link("website_url"), what: "The website" },
    { name: "WhatsApp", found: link("whatsapp_url"), what: "The WhatsApp link" },
  ];
  return (
    <SectionCard icon="link-2" title="Links Found">
      <View>
        {rows.map(({ name, found, what }) => (
          <StateRow
            key={name}
            name={`${name} Found`}
            on={found === true}
            chip={boolChip(found === undefined ? "unknown" : found)}
            detail={found === undefined ? "This payload does not carry that link." : found ? `${what} resolved.` : `${what} is not linked.`}
          />
        ))}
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
