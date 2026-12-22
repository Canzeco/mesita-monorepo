import { Linking, Pressable, StyleSheet, View } from "react-native";

import { ReadField } from "@/components/read-field";
import { SectionCard } from "@/components/section-card";
import { Text } from "@/components/text";
import { placeBoxes, STATE_KIND_LABEL, type BoxState, type PlaceBoxesInput } from "@/generated/shared/lib/place-boxes";
import type { MoneySettings } from "@/generated/shared/money-state";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

import type { AdminPlace } from "./api";
import { usePlaceStateReads, type PlaceStateReads } from "./state-reads";

// ADMIN's read-only cards (MESITA-6393), ports of web-business
// components/place-manage/sections: ScoresCard, the one States list
// (StatesByBox.tsx, MESITA-7539 and 7691) and FoursquareCard. The States'
// boxes, words and rules are the generated place-boxes.ts, never retyped;
// the rest is a cited port of each card. A fact the payload
// does not carry reads "?", never a false no.

const has = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const row = (place: AdminPlace) => place as Record<string, unknown>;

const utc = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};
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

/** What `placeBoxes` reads, from the place row and the page's three reads
 *  (web StatesByBox.tsx placeBoxesInput). */
function placeBoxesInput(place: AdminPlace, reads: PlaceStateReads, bidsLive: boolean): PlaceBoxesInput {
  const { owner, claims, payments: p } = reads;
  const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
  return {
    place: {
      state: text(place.state),
      content_state: text(place.content_state),
      business_state: text(place.business_state),
      business_state_at: text(place.business_state_at),
      built: typeof place.enriched === "boolean" ? place.enriched : has(place.enriched_at),
      built_at: text(place.enriched_at),
      premier_tier: typeof place.boost_tier === "number" ? place.boost_tier : null,
      reservations: typeof place.reservations_enabled === "boolean" ? place.reservations_enabled : null,
    },
    owner: owner ? { name: owner.name ?? owner.email ?? null } : owner,
    claims,
    payments: p
      ? {
          account: p.account,
          settings: p.settings as MoneySettings & { bids?: boolean },
          contract: p.contract ?? null,
          vouchers_on_sale: p.onSale,
          vouchers_paused: p.paused,
          room_cents: p.stock?.room_cents ?? null,
          currency: p.currency,
        }
      : p,
    bidsLive,
  };
}

/** One state (web StatesByBox.tsx BoxStateRow): its name and kind, what it
 *  means now, and its chip. A life cycle draws every value under it, the
 *  current one in ink. */
function BoxStateRow({ state: s, last }: { state: BoxState; last: boolean }) {
  return (
    <View style={[styles.boxRow, last && styles.boxRowLast]}>
      <View style={styles.stateHead}>
        <View style={styles.stateWords}>
          <View style={styles.nameLine}>
            <Text role="label">{s.name}</Text>
            <Text role="caption" tone="muted">
              {STATE_KIND_LABEL[s.kind]}
            </Text>
          </View>
          <Text role="small" tone="muted">
            {s.detail}
          </Text>
        </View>
        <View style={[styles.chip, s.on && styles.chipOn]} accessibilityLabel={`${s.name}: ${s.chip}`}>
          <Text role="status" tone={s.on ? "onInk" : "muted"}>
            {s.chip}
          </Text>
        </View>
      </View>
      {s.values ? (
        <View style={styles.values} accessibilityLabel={`${s.name}: its values`}>
          {s.values.map((v) => {
            const current = v.key === s.now;
            return (
              <View key={v.key} style={[styles.value, current ? styles.valueNow : styles.valueOff]} accessibilityLabel={`${v.label}${current ? " (now)" : ""}: ${v.line}`}>
                <Text role="counter" tone={current ? "onInk" : "muted"}>
                  {v.label}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** Admin › States › List (MESITA-7539, Pato 2026-12-20: "only one list"),
 *  read by box (MESITA-7691): Place · Profile · Team · Premier · Commerce.
 *  The boxes, words and rules are the generated place-boxes.ts, the web's
 *  own; nothing is retyped here. */
export function StatesCard({ place, lng, bidsLive }: { place: AdminPlace; lng: string; bidsLive: boolean }) {
  const reads = usePlaceStateReads(place.id, lng);
  const boxes = placeBoxes(placeBoxesInput(place, reads, bidsLive));
  return (
    <SectionCard icon="check-circle-2" title="States" subtitle="What this place holds, box by box. A life cycle shows every value it can take, the current one in black.">
      <View style={styles.boxes}>
        {boxes.map((box) => (
          <View key={box.key} accessibilityLabel={box.title}>
            <View style={styles.boxHead}>
              <Text role="strong">{box.title}</Text>
              <Text role="small" tone="muted">
                {box.line}
              </Text>
            </View>
            {box.states.map((s, i) => (
              <BoxStateRow key={s.key} state={s} last={i === box.states.length - 1} />
            ))}
          </View>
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
  boxes: { gap: space.xl },
  boxHead: { gap: 2, paddingBottom: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  boxRow: { gap: space.md, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  boxRowLast: { borderBottomWidth: 0, paddingBottom: 0 },
  stateHead: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.lg },
  stateWords: { flex: 1, minWidth: 0, gap: 4 },
  nameLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: space.sm },
  chip: { borderRadius: radius.full, backgroundColor: colors.fill, paddingHorizontal: space.md, paddingVertical: space.xs },
  chipOn: { backgroundColor: colors.ink },
  values: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  value: { borderRadius: radius.full, paddingHorizontal: space.md, paddingVertical: space.xs },
  valueNow: { backgroundColor: colors.ink },
  valueOff: { borderWidth: 1, borderColor: colors.border },
  scoreRow: { gap: 2, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  between: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.md },
  nums: { fontVariant: ["tabular-nums"] },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  underline: { textDecorationLine: "underline" },
});
