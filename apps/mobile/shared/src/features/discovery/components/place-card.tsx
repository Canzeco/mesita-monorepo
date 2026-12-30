import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import i18n from "@/lib/i18n/config";
import { notePremierAd } from "@/lib/track";
import { colors, motion, radius, space, text, tracking, type, weight } from "@/theme";

import { bonusPctWords, type CardBonus } from "@/generated/shared/lib/offers";

import { cardBonusesOf, factsOf, placeholderOf, type CatalogPlace } from "../model";
import { LikesHead } from "./likes-head";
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
  /** Search's map card (MESITA-5171): the same box, smaller, no border. */
  map?: boolean;
  /** What the box lies on: the ticket line's two notches show it. */
  ground?: string;
  /** The guest's live table here (MESITA-4453): Reserve says its status. */
  table?: CardTable | null;
};

/** A live table, drawn: its status word and "Thu 19 · 20:00". */
export type CardTable = { label: string; when: string };

/** Reserve and Prepay, on a list and on the map; Like and Share's circle. */
export const CARD_BUTTON = { list: 40, map: 36 } as const;
export const CARD_ROUND = 36;
/** The photo's width and least height. */
export const CARD_PHOTO = { list: { width: 104, height: 96 }, map: { width: 84, height: 76 } } as const;
const NOTCH = 18;

/**
 * One place, the design system's PlaceCard, a ticket (Pato, 2026-12-30,
 * MESITA-8205, picked from twenty drawings). Top to bottom:
 *
 *   (A)(L)(M) Ana                         ♡  ↗
 *             and 12 others like this
 *   [photo]   ★ Premier  Partner
 *             El Rey del Cabrito
 *             $$$ · Mexican restaurant
 *             Open until 23:00
 *   )- - - - - - - - - - - - - - - - - - - - -(
 *   [ Reserve ]              [ Prepay +20% ]
 *
 * WHO LIKES IT COMES FIRST. With no likes there is no head: the box starts
 * with the place, and Like and Share stand beside its name. Reserve is black,
 * on the left; Prepay green, on the right, with the best voucher bonus the
 * place really offers now. One alone takes the row; neither, no ticket line.
 * PREMIER AND PARTNER ARE TWO FACTS: Premier paid to be there, a Partner
 * sells a voucher with a bonus here (the Guide's own rule). No follower
 * counts, no Pay Bill and no Bid on a card. The whole box opens the place;
 * each button catches its own tap.
 */
export function PlaceCard({ place, saved, onOpen, onSave, onShare, onGenerate, onReserve, onPrepay, showScores = false, ad = false, rank = null, map = false, ground = colors.paper, table = null }: Props) {
  const t = useT();
  const facts = factsOf(place);
  const google = place.googleOnly === true;
  const bonus = cardBonusesOf(place).at(0) ?? null;
  // A LIVE TABLE SAYS ITS STATUS (MESITA-4453): Reserve names it, and shows
  // even if the place stopped taking reservations since.
  const holding = google ? null : table;
  const reservable = holding !== null || (!google && place.reservable === true);
  const placeholder = placeholderOf(place);
  const likes = google ? null : (place.likes ?? null);
  const size = map ? "map" : "list";
  const button = { height: CARD_BUTTON[size] };
  // On the map, under a head, the tags share the name's line; both at once
  // keep their marks only, so the name is still read.
  const tagsBeside = map && likes !== null;
  const addable = google && onGenerate !== undefined;
  // An ad slot opened is a tap (MESITA-4460); once per launch.
  const open = () => {
    if (ad) notePremierAd(place.id, "tap");
    (google ? onGenerate : onOpen)?.();
  };
  const rounds = google ? null : (
    <View style={styles.rounds}>
      <RoundButton
        icon={saved ? "heart-filled" : "heart"}
        spoken={i18n.t(saved ? "place.spoken.unfavorite" : "place.spoken.favorite", { place: place.name })}
        onPress={onSave}
        on={saved}
      />
      <RoundButton icon="share-2" spoken={`${t("home.label.share")} ${place.name}`} onPress={onShare} />
    </View>
  );
  return (
    <View style={[styles.card, map && styles.cardMap]}>
      <Pressable accessible={false} onPress={open} style={[styles.top, map && styles.topMap]}>
        {likes ? (
          <View style={styles.head}>
            <LikesHead likes={likes} small={map} />
            {rounds}
          </View>
        ) : null}
        <View style={[styles.place, map && styles.placeMap]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={google ? t("home.label.createOnMesita", { name: place.name }) : i18n.t("place.spoken.open", { place: place.name })}
            accessibilityState={{ disabled: google && !onGenerate }}
            disabled={google && !onGenerate}
            onPress={open}
            style={[styles.photo, { width: CARD_PHOTO[size].width, minHeight: CARD_PHOTO[size].height }]}
          >
            {place.photo ? (
              <Image source={place.photo} style={StyleSheet.absoluteFill} contentFit="cover" transition={motion.fast} recyclingKey={place.id} />
            ) : (
              <View style={styles.placeholder}>
                {placeholder.kind === "emoji" ? <Text style={styles.emoji}>{placeholder.emoji}</Text> : <Text style={styles.initial}>{placeholder.text}</Text>}
              </View>
            )}
          </Pressable>
          <View style={styles.info}>
            {tagsBeside ? null : <Tags premier={place.isPremier} partner={bonus !== null} />}
            <View style={styles.nameRow}>
              <View style={styles.nameSide}>
                <Text numberOfLines={map ? 1 : 2} style={[styles.name, map && styles.nameMap, styles.shrink]}>
                  {place.name}
                </Text>
                {tagsBeside ? <Tags premier={place.isPremier} partner={bonus !== null} short={place.isPremier && bonus !== null} /> : null}
              </View>
              {likes ? null : rounds}
            </View>
            {facts.price || facts.kind ? (
              <View style={styles.line}>
                {facts.price ? (
                  <Text role="small" accessibilityLabel={facts.price} style={styles.priceOn} testID="place-price">
                    {facts.price}
                    <Text role="small" style={styles.priceOff}>{"$".repeat(Math.max(0, 4 - facts.price.length))}</Text>
                  </Text>
                ) : null}
                {facts.price && facts.kind ? <Text role="small" tone="muted">·</Text> : null}
                {facts.kind ? (
                  <Text role="small" tone="muted" numberOfLines={1} style={styles.shrink}>
                    {facts.kind}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {facts.open || facts.distance ? (
              <View style={styles.line}>
                {/* OPEN IN THE SYSTEM'S POSITIVE GREEN, CLOSED MUTED (MESITA-7519). */}
                {facts.open ? <Text role="small" style={facts.open.now ? styles.open : styles.closed}>{facts.open.now ? t("app.label.open") : t("home.label.closed")}</Text> : null}
                {facts.open?.when ? (
                  <Text role="small" tone="muted" numberOfLines={1} style={styles.shrink} testID="place-hours">{facts.open.when}</Text>
                ) : null}
                {facts.open && facts.distance ? <Text role="small" tone="muted">·</Text> : null}
                {facts.distance ? <Text role="small" tone="muted" numberOfLines={1}>{facts.distance}</Text> : null}
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
      {reservable || bonus || addable ? (
        <View style={[styles.stub, map && styles.stubMap]}>
          <Svg style={styles.dashes} width="100%" height={2} pointerEvents="none">
            <Line x1="0" y1="1" x2="100%" y2="1" stroke={colors.border} strokeWidth={2} strokeDasharray="5 4" />
          </Svg>
          <View style={[styles.notch, styles.notchLeft, { backgroundColor: ground }]} pointerEvents="none" />
          <View style={[styles.notch, styles.notchRight, { backgroundColor: ground }]} pointerEvents="none" />
          <View style={styles.actions} testID={map ? "map-offer-row" : "offer-row"}>
            {reservable ? <ReserveButton name={place.name} table={holding} size={button} onPress={onReserve ?? onOpen} /> : null}
            {bonus ? <PrepayButton name={place.name} bonus={bonus} size={button} onPress={onPrepay ?? onOpen} /> : null}
            {addable ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("home.label.createOnMesita", { name: place.name })} onPress={onGenerate} style={({ pressed }) => [styles.action, styles.reserve, button, pressed && styles.pressed]}>
                <Icon strokeWidth={2} name="sparkles" size={14} color={colors.onInk} />
                <Text numberOfLines={1} style={[styles.word, styles.onReserve]}>{t("home.label.add")}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
      {/* Over the box's top right, above the photo's neighbours: temporary. */}
      {showScores ? <ScoreLabel area={place.area ?? null} ad={ad} lane={place.lane ?? undefined} rank={rank} /> : null}
    </View>
  );
}

/** Premier, pink, and Partner, green, each with its mark. `short`: the marks alone. */
function Tags({ premier, partner, short = false }: { premier: boolean; partner: boolean; short?: boolean }) {
  if (!premier && !partner) return null;
  return (
    <View style={styles.tags}>
      {premier ? <Tag icon="star-filled" word={placeWord("wordPremier")} ground={colors.reserve} ink={colors.ink} short={short} /> : null}
      {partner ? <Tag icon="card" word={placeWord("wordPartner")} ground={colors.prepay} ink={colors.onPrepay} short={short} /> : null}
    </View>
  );
}

function Tag({ icon, word, ground, ink, short }: { icon: IconName; word: string; ground: string; ink: string; short: boolean }) {
  return (
    <View style={[styles.tag, { backgroundColor: ground }]} accessible accessibilityLabel={word}>
      <Icon strokeWidth={2} name={icon} size={12} color={ink} />
      {short ? null : <Text numberOfLines={1} style={[styles.tagWord, { color: ink }]}>{word}</Text>}
    </View>
  );
}

type ActionProps = { name: string; size: { height: number }; onPress: () => void };

/** The calendar check and the word, or a live table's status (MESITA-6749). */
function ReserveButton({ name, table, size, onPress }: ActionProps & { table: CardTable | null }) {
  const spoken = table
    ? i18n.t("place.spoken.tableAt", { label: table.label, place: name, when: table.when })
    : i18n.t("place.spoken.reserveAt", { place: name });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} style={({ pressed }) => [styles.action, styles.reserve, size, pressed && styles.pressed]}>
      <Icon strokeWidth={2} name="calendar-check" size={14} color={colors.onInk} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.word, styles.onReserve, styles.shrink]}>
        {table ? table.label : i18n.t("app.label.reserve")}
      </Text>
    </Pressable>
  );
}

/** "Prepay +20%", green with dark words: the web's word (MESITA-8176). */
function PrepayButton({ name, bonus, size, onPress }: ActionProps & { bonus: CardBonus }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={placeWord("wordPrepayAtSpoken", { place: name, pct: bonus.pct })}
      onPress={onPress}
      style={({ pressed }) => [styles.action, styles.prepay, size, pressed && styles.pressed]}
      testID="card-prepay"
    >
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.word, styles.onPrepay, styles.shrink]}>
        {`${placeWord("wordPrepay")} ${bonusPctWords(bonus.pct)}`}
      </Text>
    </Pressable>
  );
}

/** Like or Share: a grey circle. `on`: liked, ink with a white heart (MESITA-5310). */
function RoundButton({ icon, spoken, onPress, on = false }: { icon: IconName; spoken: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} hitSlop={4} onPress={onPress} style={({ pressed }) => [styles.round, on && styles.roundOn, pressed && styles.pressed]}>
      <Icon strokeWidth={2} name={icon} size={16} color={on ? colors.onInk : colors.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // THE SYSTEM'S CARD (MESITA-7519): paper, a hairline, the 22 corner
  // (radius-xl). On a list it wears no shadow.
  card: { overflow: "hidden", backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.hairline, borderRadius: radius["2xl"] },
  // No hairline on the map (Pato, MESITA-7387); every card there is one height.
  cardMap: { flex: 1, borderWidth: 0 },
  top: { gap: 10, padding: space.md },
  topMap: { flexGrow: 1, gap: space.sm, padding: 10, paddingBottom: space.sm },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
  rounds: { flexShrink: 0, flexDirection: "row", gap: space.sm },
  round: { width: CARD_ROUND, height: CARD_ROUND, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.cardButton },
  roundOn: { backgroundColor: colors.ink },
  place: { flexDirection: "row", gap: space.md },
  // The photo takes the room a place with no buttons leaves.
  placeMap: { flexGrow: 1, gap: 10 },
  photo: { flexShrink: 0, overflow: "hidden", borderRadius: radius.md, backgroundColor: colors.fill },
  // No photo: the place's mark on ink (the system's PlaceCard).
  placeholder: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  emoji: { ...text["4xl"], lineHeight: text["4xl"].fontSize },
  initial: { ...text["4xl"], lineHeight: text["4xl"].fontSize, fontWeight: weight.bold, letterSpacing: text["4xl"].fontSize * tracking.tight, color: colors.onInk },
  info: { flex: 1, minWidth: 0, justifyContent: "center", gap: space.xs },
  nameRow: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  nameSide: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 },
  // title-3 (20/25), semibold.
  name: { ...type.boxTitle, color: colors.ink },
  nameMap: { ...type.heading },
  tags: { flexShrink: 0, flexDirection: "row", gap: space.xs },
  tag: { height: 20, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, borderRadius: radius.full },
  tagWord: { ...text.xs, fontWeight: weight.semibold },
  line: { flexDirection: "row", alignItems: "center", gap: space.xs },
  // The price tier: the place's signs dark, the unused ones faint.
  priceOn: { color: colors.priceSign, fontWeight: weight.semibold },
  priceOff: { color: colors.priceSignOff, fontWeight: weight.semibold },
  open: { color: colors.good, fontWeight: weight.semibold },
  closed: { color: colors.muted },
  shrink: { flexShrink: 1 },
  // THE TICKET LINE: dashes across the box, a notch cut in each side. Drawn:
  // iOS has no dashed border on one side alone.
  stub: { padding: space.md },
  stubMap: { padding: 10 },
  dashes: { position: "absolute", top: -1, left: 0, right: 0 },
  notch: { position: "absolute", top: -NOTCH / 2, width: NOTCH, height: NOTCH, borderRadius: radius.full, borderWidth: 1, borderColor: colors.hairline },
  notchLeft: { left: -NOTCH / 2 - 1 },
  notchRight: { right: -NOTCH / 2 - 1 },
  actions: { flexDirection: "row", gap: space.sm },
  action: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: space.xs, borderRadius: radius.full },
  reserve: { backgroundColor: colors.ink },
  prepay: { backgroundColor: colors.prepay },
  word: { ...text.sm, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  onReserve: { color: colors.onInk },
  onPrepay: { color: colors.onPrepay },
  /** Pressed: the system's 0.99 press. */
  pressed: { transform: [{ scale: 0.99 }] },
});
