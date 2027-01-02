import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { FacebookLogo, InstagramLogo } from "@/components/channel-marks";
import { Icon, type IconName, PremierSeal } from "@/components/icon";
import { Text } from "@/components/text";
import i18n from "@/lib/i18n/config";
import { notePremierAd } from "@/lib/track";
import { colors, motion, radius, space, text, tracking, type, weight } from "@/theme";

import { formatCompactCount } from "@/generated/shared/lib/format";
import { type CardBonus } from "@/generated/shared/lib/offers";

import { cardBonusesOf, factsOf, placeholderOf, type CatalogPlace } from "../model";
import { ScoreLabel, type Rank } from "./score-label";
import { useT } from "@/lib/i18n/useT";
import { placeWord } from "@/lib/i18n/place-catalog";

type Props = {
  place: CatalogPlace;
  saved: boolean;
  onOpen: () => void;
  onSave: () => void;
  onShare: () => void;
  /** A Google-only place: one Add button instead of Like and Share. */
  onGenerate?: () => void;
  onReserve?: () => void;
  /** Prepay's tap: the place's buy page; the place opens when absent. */
  onPrepay?: () => void;
  /** The temporary score label (Discovery's Score overlay switch, MESITA-4757). */
  showScores?: boolean;
  ad?: boolean;
  rank?: Rank | null;
  /** Search's map card (MESITA-5171): the same box, a touch smaller. */
  map?: boolean;
  /** The guest's live table here (MESITA-4453): Reserve says its status. */
  table?: CardTable | null;
};

/** A live table, drawn: its status word and "Thu 19 · 20:00". */
export type CardTable = { label: string; when: string };

/** Every button on the card; Like and Share are circles of it. */
export const CARD_BUTTON = 44;
/** The photo's least height: half the card wide, flush to its edges. */
export const CARD_PHOTO = { list: 185, map: 176 } as const;
/** Round the buttons. */
export const CARD_PAD = 10;
/** A whole card: the photo, the line, the buttons. */
export const CARD_HEIGHT = {
  list: CARD_PHOTO.list + 1 + CARD_PAD + CARD_BUTTON + CARD_PAD,
  map: CARD_PHOTO.map + 1 + CARD_PAD + CARD_BUTTON + CARD_PAD,
} as const;

/**
 * One place, the design system's PlaceCard: half photo, half facts, the
 * buttons under a thin line (Pato, 2027-01-02, MESITA-8274, box 56):
 *
 *   ┌────────────┬─────────────────────┐
 *   │            │ El Rey del Cabrito  │
 *   │            │ Premier  Partner    │
 *   │   photo    │ $$$ · Mexican       │
 *   │            │ Open until 23:00    │
 *   │            │ 2.6 km · Centro     │
 *   │            │ G 12K  Ig 9.3K      │
 *   ├────────────┴─────────────────────┤
 *   │ ♡  ↗  [ Reserve ] [   Prepay   ] │
 *   │                   [ Up to 20%  ] │
 *   └──────────────────────────────────┘
 *
 * Reserve is black, Prepay green with the best voucher bonus the place really
 * offers now. One alone takes the room; neither, Like and Share share it, with
 * their words. No card says who likes the place (Pato, MESITA-8234).
 * PREMIER AND PARTNER ARE TWO FACTS: Premier paid to be there, a Partner
 * sells a voucher with a bonus here (the Guide's own rule). No Google stars,
 * no Pay Bill and no Bid on a card. The whole box opens the place; each
 * button catches its own tap.
 */
export function PlaceCard({ place, saved, onOpen, onSave, onShare, onGenerate, onReserve, onPrepay, showScores = false, ad = false, rank = null, map = false, table = null }: Props) {
  const t = useT();
  const facts = factsOf(place);
  const google = place.googleOnly === true;
  const bonus = cardBonusesOf(place).at(0) ?? null;
  // A LIVE TABLE SAYS ITS STATUS (MESITA-4453): Reserve names it, and shows
  // even if the place stopped taking reservations since.
  const holding = google ? null : table;
  const reservable = holding !== null || (!google && place.reservable === true);
  const placeholder = placeholderOf(place);
  const addable = google && onGenerate !== undefined;
  // An ad slot opened is a tap (MESITA-4460); once per launch.
  const open = () => {
    if (ad) notePremierAd(place.id, "tap");
    (google ? onGenerate : onOpen)?.();
  };
  // Neither Reserve nor Prepay: Like and Share fill the row and say their words.
  const wide = !reservable && bonus === null;
  return (
    <View style={[styles.card, map && styles.cardMap]}>
      <Pressable accessible={false} onPress={open} style={[styles.top, { minHeight: CARD_PHOTO[map ? "map" : "list"] }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={google ? t("home.label.createOnMesita", { name: place.name }) : i18n.t("place.spoken.open", { place: place.name })}
          accessibilityState={{ disabled: google && !onGenerate }}
          disabled={google && !onGenerate}
          onPress={open}
          style={styles.photo}
        >
          {place.photo ? (
            <Image source={place.photo} style={StyleSheet.absoluteFill} contentFit="cover" transition={motion.fast} recyclingKey={place.id} />
          ) : (
            <View style={styles.placeholder}>
              {placeholder.kind === "emoji" ? <Text style={styles.emoji}>{placeholder.emoji}</Text> : <Text style={styles.initial}>{placeholder.text}</Text>}
            </View>
          )}
        </Pressable>
        <View style={[styles.info, map && styles.infoMap]}>
          <Text numberOfLines={2} style={[styles.name, map && styles.nameMap]}>{place.name}</Text>
          <Tags premier={place.isPremier} partner={bonus !== null} map={map} />
          {facts.price || facts.kind || facts.open || facts.where ? (
            <View>
              {facts.price || facts.kind ? (
                <View style={styles.line}>
                  {facts.price ? <Text role="note" tone="muted" testID="place-price">{facts.price}</Text> : null}
                  {facts.price && facts.kind ? <Text role="note" tone="muted">·</Text> : null}
                  {facts.kind ? <Text role="note" tone="muted" numberOfLines={1} style={styles.shrink}>{facts.kind}</Text> : null}
                </View>
              ) : null}
              {facts.open ? (
                <View style={styles.line}>
                  {/* OPEN IN THE SYSTEM'S POSITIVE GREEN, CLOSED MUTED (MESITA-7519). */}
                  <Text role="note" style={facts.open.now ? styles.open : styles.closed}>{facts.open.now ? t("app.label.open") : t("home.label.closed")}</Text>
                  {facts.open.when ? <Text role="note" tone="muted" numberOfLines={1} style={styles.shrink} testID="place-hours">{facts.open.when}</Text> : null}
                </View>
              ) : null}
              {facts.where ? <Text role="note" tone="muted" numberOfLines={1} testID="place-where">{facts.where}</Text> : null}
            </View>
          ) : null}
          <Counts counts={place.counts} />
        </View>
      </Pressable>
      {google && !addable ? null : (
        <View style={[styles.actions, map && styles.actionsMap]} testID={map ? "map-offer-row" : "offer-row"}>
          {addable ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t("home.label.createOnMesita", { name: place.name })} onPress={onGenerate} style={({ pressed }) => [styles.action, styles.reserve, pressed && styles.pressed]}>
              <Icon strokeWidth={2} name="sparkles" size={16} color={colors.onInk} />
              <Text numberOfLines={1} style={[styles.word, styles.onReserve]}>{t("home.label.add")}</Text>
            </Pressable>
          ) : (
            <>
              <GreyButton
                icon={saved ? "heart-filled" : "heart"}
                word={wide ? t(saved ? "app.label.liked" : "app.label.like") : null}
                spoken={i18n.t(saved ? "place.spoken.unfavorite" : "place.spoken.favorite", { place: place.name })}
                onPress={onSave}
                on={saved}
              />
              <GreyButton icon="share-2" word={wide ? t("home.label.share") : null} spoken={`${t("home.label.share")} ${place.name}`} onPress={onShare} />
              {reservable ? <ReserveButton name={place.name} table={holding} map={map} onPress={onReserve ?? onOpen} /> : null}
              {bonus ? <PrepayButton name={place.name} bonus={bonus} map={map} onPress={onPrepay ?? onOpen} /> : null}
            </>
          )}
        </View>
      )}
      {/* Over the box's top right, above the photo's neighbours: temporary. */}
      {showScores ? <ScoreLabel area={place.area ?? null} ad={ad} lane={place.lane ?? undefined} rank={rank} /> : null}
    </View>
  );
}

/** Premier, gold, and Partner, green, each with the seal in dark (MESITA-8270). */
function Tags({ premier, partner, map }: { premier: boolean; partner: boolean; map: boolean }) {
  if (!premier && !partner) return null;
  return (
    <View style={styles.tags}>
      {premier ? <Tag word={placeWord("wordPremier")} ground={colors.premierGold} ink={colors.premierInk} map={map} /> : null}
      {partner ? <Tag word={placeWord("wordPartner")} ground={colors.prepay} ink={colors.onPrepay} map={map} /> : null}
    </View>
  );
}

function Tag({ word, ground, ink, map }: { word: string; ground: string; ink: string; map: boolean }) {
  return (
    <View style={[styles.tag, map && styles.tagMap, { backgroundColor: ground }]} accessible accessibilityLabel={word}>
      <PremierSeal size={map ? 10 : 12} color={ink} check={ground} />
      <Text numberOfLines={1} style={[styles.tagWord, { color: ink }]}>{word}</Text>
    </View>
  );
}

/** Google reviews, Instagram and Facebook followers: the mark and the number.
 *  A count not known is left out; one that does not fit drops whole. */
function Counts({ counts }: { counts: CatalogPlace["counts"] }) {
  const t = useT();
  const known = (["google", "instagram", "facebook"] as const).flatMap((key) => {
    const count = counts?.[key];
    return count ? [{ key, value: formatCompactCount(count) }] : [];
  });
  if (known.length === 0) return null;
  return (
    <View style={styles.counts} testID="place-counts">
      {known.map(({ key, value }) => (
        <View
          key={key}
          accessible
          accessibilityLabel={t(key === "google" ? "place.stat.reviews" : "place.stat.followers", { value, channel: CHANNEL[key] })}
          style={styles.count}
        >
          {key === "google" ? <Icon name="google" size={COUNT_MARK} /> : key === "instagram" ? <InstagramLogo size={COUNT_MARK} /> : <FacebookLogo size={COUNT_MARK} />}
          <Text role="counter">{value}</Text>
        </View>
      ))}
    </View>
  );
}
const CHANNEL = { google: "Google", instagram: "Instagram", facebook: "Facebook" } as const;
const COUNT_MARK = 13;

type ActionProps = { name: string; map: boolean; onPress: () => void };

/** The calendar check and the word, or a live table's status (MESITA-6749). */
function ReserveButton({ name, table, map, onPress }: ActionProps & { table: CardTable | null }) {
  const spoken = table
    ? i18n.t("place.spoken.tableAt", { label: table.label, place: name, when: table.when })
    : i18n.t("place.spoken.reserveAt", { place: name });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} style={({ pressed }) => [styles.action, map && styles.actionMap, styles.reserve, pressed && styles.pressed]}>
      <Icon strokeWidth={2} name="calendar-check" size={map ? 14 : 16} color={colors.onInk} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.word, map && styles.wordMap, styles.onReserve, styles.shrink]}>
        {table ? table.label : i18n.t("app.label.reserve")}
      </Text>
    </Pressable>
  );
}

/** Prepay over "Up to 20%", green with dark words. NEVER A FLAT "+20%" (Pato,
 *  2027-01-02: "that is a lie"): the number is the best voucher's, and a
 *  smaller voucher gives less. */
function PrepayButton({ name, bonus, map, onPress }: ActionProps & { bonus: CardBonus }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={placeWord("wordPrepayAtSpoken", { place: name, pct: bonus.pct })}
      onPress={onPress}
      style={({ pressed }) => [styles.action, styles.stacked, styles.prepay, pressed && styles.pressed]}
      testID="card-prepay"
    >
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.word, map && styles.wordMap, styles.onPrepay, styles.shrink]}>
        {placeWord("wordPrepay")}
      </Text>
      <Text numberOfLines={1} style={[styles.upTo, styles.onPrepay]}>{i18n.t("home.label.upToPct", { pct: bonus.pct })}</Text>
    </Pressable>
  );
}

/** Like or Share: a grey circle, or with its word a capsule that fills the
 *  row. `on`: liked, a pink heart. */
function GreyButton({ icon, word, spoken, onPress, on = false }: { icon: IconName; word: string | null; spoken: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={icon === "share-2" ? undefined : { selected: on }}
      onPress={onPress}
      style={({ pressed }) => [word ? styles.action : styles.round, styles.grey, pressed && styles.pressed]}
    >
      <Icon strokeWidth={2} name={icon} size={18} color={on ? colors.reserve : colors.ink} />
      {word ? <Text numberOfLines={1} style={[styles.word, styles.onGrey]}>{word}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // THE SYSTEM'S CARD: paper on the grey page, the 22 corner, no edge.
  card: { overflow: "hidden", backgroundColor: colors.paper, borderRadius: radius["2xl"] },
  // Every card on the rail is one height; the photo takes what is left.
  cardMap: { flex: 1 },
  top: { flexGrow: 1, flexDirection: "row" },
  photo: { flex: 1, overflow: "hidden", backgroundColor: colors.fill },
  // No photo: the place's mark on ink (the system's PlaceCard).
  placeholder: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  emoji: { ...text["4xl"], lineHeight: text["4xl"].fontSize },
  initial: { ...text["4xl"], lineHeight: text["4xl"].fontSize, fontWeight: weight.bold, letterSpacing: text["4xl"].fontSize * tracking.tight, color: colors.onInk },
  info: { flex: 1, minWidth: 0, justifyContent: "center", gap: 7, padding: space.md },
  infoMap: { gap: 5 },
  // title-3 (20/25), bold; on the map headline (17/22).
  name: { ...type.payTitle, color: colors.ink },
  nameMap: { ...type.barTitle },
  tags: { flexDirection: "row", gap: space.xs },
  tag: { flexShrink: 1, height: 18, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: 7, borderRadius: radius.full },
  tagMap: { gap: 3, paddingHorizontal: 5 },
  tagWord: { ...type.tag, flexShrink: 1 },
  line: { flexDirection: "row", alignItems: "center", gap: space.xs },
  // One line: a count past the edge wraps under the clip, never cut in half.
  counts: { flexDirection: "row", flexWrap: "wrap", columnGap: space.sm, rowGap: space.sm, maxHeight: 20, overflow: "hidden" },
  count: { flexDirection: "row", alignItems: "center", gap: 3 },
  open: { color: colors.good, fontWeight: weight.semibold },
  closed: { color: colors.muted },
  shrink: { flexShrink: 1 },
  actions: { flexDirection: "row", gap: space.sm, padding: CARD_PAD, borderTopWidth: 1, borderColor: colors.hairline },
  actionsMap: { gap: 6 },
  actionMap: { gap: space.xs },
  // Each as wide as its word, then the room left shared.
  action: { flexGrow: 1, flexShrink: 1, minWidth: 0, height: CARD_BUTTON, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: space.xs, borderRadius: radius.full },
  round: { flexShrink: 0, width: CARD_BUTTON, height: CARD_BUTTON, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  grey: { backgroundColor: colors.cardButton },
  reserve: { backgroundColor: colors.ink },
  prepay: { backgroundColor: colors.prepay },
  word: { ...text.sm, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  // Two lines in one button: the word, then how much it can give.
  stacked: { flexDirection: "column", gap: 0 },
  upTo: { ...type.meta, fontVariant: ["tabular-nums"] },
  wordMap: { ...text.body, fontWeight: weight.bold },
  onGrey: { color: colors.ink },
  onReserve: { color: colors.onInk },
  onPrepay: { color: colors.onPrepay },
  /** Pressed: the system's 0.99 press. */
  pressed: { transform: [{ scale: 0.99 }] },
});
