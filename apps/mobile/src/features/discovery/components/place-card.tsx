import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon, PremierSeal, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import i18n from "@/lib/i18n/config";
import { notePremierAd } from "@/lib/track";
import { colors, leading, motion, radius, text, tracking, weight } from "@/theme";

import { cardOffers, factsOf, placeholderOf, type CatalogPlace } from "../model";
import { LikesBar } from "./likes-bar";
import { ScoreLabel, type Rank } from "./score-label";

type Props = {
  place: CatalogPlace;
  saved: boolean;
  onOpen: () => void;
  onSave: () => void;
  onShare: () => void;
  /** A Google-only place: one Generate Profile button instead of Save and Share. */
  onGenerate?: () => void;
  onReserve?: () => void;
  /** Prepay's tap; the place opens when absent. */
  onPrepay?: () => void;
  /** The temporary score label (Discovery's Score overlay switch, MESITA-4757). */
  showScores?: boolean;
  ad?: boolean;
  rank?: Rank | null;
  /** Search's map card (MESITA-5171): Premier along the photo's bottom, the
   *  photo's width; Reserve and Prepay side by side on one row. PHOTO 5,
   *  INFO 8 and shorter (MESITA-5175): no square, a one-line name, two fact
   *  lines (kind; distance · stars · Open or Closed). */
  map?: boolean;
  /** Home's ranked rows only (MESITA-5226): the white like bar when the
   *  card has no Prepay and no Reserve. */
  likesBar?: boolean;
  /** The guest's live table here (MESITA-4453): Reserve says its status. */
  table?: CardTable | null;
};

/** A live table, drawn: its status word and "Thu 19 · 20:00". */
export type CardTable = { label: string; when: string };

/** The web's card buttons: 32 tall, corner 8 (CARD_BUTTON_BOX). */
const BUTTON = 32;
/** The web's one 8 pt step: list, row, inside the info box (ROW_INFO p-2 gap-2). */
const STEP = 8;

/**
 * One place, the web's PlaceRowCard: the photo square on the left, the info
 * box on the right, touching. The square is the row's minimum; the info side
 * grows with its facts and buttons and the photo stretches with it
 * (MESITA-5024). The whole info box opens the place; Reserve, Save and Share
 * catch their own taps.
 */
export function PlaceCard({ place, saved, onOpen, onSave, onShare, onGenerate, onReserve, onPrepay, showScores = false, ad = false, rank = null, map = false, likesBar = false, table = null }: Props) {
  const facts = factsOf(place);
  const prepay = cardOffers(place)[0] ?? null;
  const google = place.googleOnly === true;
  // A LIVE TABLE SAYS ITS STATUS (MESITA-4453, the web's PlaceBannerRow
  // `reserveLabel`): the red half names it, and shows even if the place
  // stopped taking reservations since.
  const holding = google ? null : table;
  const reservable = !google && (place.reservable === true || holding !== null);
  const placeholder = placeholderOf(place);
  // TWO SLOTS, THE EMPTY ONE IS SOCIAL PROOF (Pato, 2026-11-30, MESITA-5248,
  // the web's PlaceRowCard): Prepay (green) and Reserve (red) each own a
  // slot; when either is missing, the grey "like this" bar takes it.
  // SOCIAL PROOF ON TOP, ALWAYS (MESITA-5348, the web's): over Reserve | Prepay.
  const likes = likesBar && !map && !google ? (place.likes ?? null) : null;
  // TWO CELLS, NO MARKS (MESITA-5539, the web's PlaceBannerRow): Reserve and
  // Discounts sharing the row are their word alone; one alone keeps its mark.
  // The green word is `place.cardOffer` (MESITA-6547): "Discounts", "Descuentos".
  const marks = !(prepay && reservable);
  // An ad slot opened is a tap (MESITA-4460, the web's openCard); once per launch.
  const open = () => {
    if (ad) notePremierAd(place.id, "tap");
    (google ? onGenerate : onOpen)?.();
  };
  return (
    <View style={[styles.card, map && styles.flex]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={google ? `Create ${place.name} on Mesita` : i18n.t("place.spoken.open", { place: place.name })}
        accessibilityState={{ disabled: google && !onGenerate }}
        disabled={google && !onGenerate}
        onPress={open}
        style={[styles.photoBox, map && styles.five]}
      >
        {map ? null : <View style={styles.square} />}
        {/* Drawn first: the web's Premier pill and offer box are z-10 above it. */}
        {place.photo ? (
          <Image
            source={place.photo}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={motion.fast}
            recyclingKey={place.id}
          />
        ) : (
          <View style={styles.placeholder}>
            {placeholder.kind === "emoji" ? (
              <Text style={styles.emoji}>{placeholder.emoji}</Text>
            ) : (
              <Text tone="muted" style={styles.initial}>
                {placeholder.text}
              </Text>
            )}
          </View>
        )}
        {showScores ? <ScoreLabel area={place.area ?? null} ad={ad} lane={place.lane ?? undefined} rank={rank} /> : null}
        {/* Premier at the photo's top-left, Save's width: (100% − 25) / 2; it
            says "Promoted" (MESITA-6389, was "Premier")
            (MESITA-5090, MESITA-5117). */}
        {place.isPremier ? (
          <View style={map ? styles.premierMap : styles.premierRow} pointerEvents="none">
            <View style={[styles.premier, map && styles.premierMapPill]}>
              <PremierSeal size={16} color={colors.offerBox} check={colors.onInk} />
              <Text style={styles.premierWord}>{i18n.t("place.promoted")}</Text>
            </View>
            {map ? null : <View style={styles.flex} />}
          </View>
        ) : null}
      </Pressable>

      <Pressable accessible={false} onPress={open} style={[styles.info, map && styles.eight]}>
        <View style={styles.words}>
          <Text numberOfLines={map ? 1 : 2} style={styles.name}>
            {place.name}
          </Text>
          {facts.price || facts.kind ? (
            <View style={styles.line}>
              {facts.price ? (
                <Text role="small" testID="place-price">
                  {facts.price}
                </Text>
              ) : null}
              {facts.price && facts.kind ? <Text role="small">·</Text> : null}
              {facts.kind ? (
                <Text role="small" numberOfLines={1} style={styles.shrink}>
                  {facts.kind}
                </Text>
              ) : null}
            </View>
          ) : null}
          {facts.rating || facts.distance || (map && facts.open) ? (
            <View style={styles.line}>
              {/* Distance first (MESITA-5164), as on the web. */}
              {facts.distance ? (
                <View style={styles.pair}>
                  <Icon strokeWidth={2} name="navigation-filled" size={14} color={colors.ink} />
                  <Text role="small" numberOfLines={1}>
                    {facts.distance}
                  </Text>
                </View>
              ) : null}
              {facts.rating && facts.distance ? <Text role="small">·</Text> : null}
              {facts.rating ? (
                <View style={[styles.pair, map ? null : styles.shrink]}>
                  <Icon strokeWidth={2} name="star-filled" size={14} color={colors.ink} />
                  <Text role="small">{facts.rating}</Text>
                  {facts.reviews && !map ? <Text role="small" numberOfLines={1} style={styles.shrink}>{`(${facts.reviews})`}</Text> : null}
                </View>
              ) : null}
              {map && facts.open && (facts.rating || facts.distance) ? <Text role="small">·</Text> : null}
              {map && facts.open ? (
                <Text role="small" numberOfLines={1}>
                  {facts.open.now ? "Open" : "Closed"}
                </Text>
              ) : null}
            </View>
          ) : null}
          {facts.open && !map ? (
            <View style={styles.line}>
              <Icon strokeWidth={2} name="clock" size={14} color={colors.ink} />
              <Text role="small">{facts.open.now ? "Open" : "Closed"}</Text>
              {facts.open.when ? (
                <Text role="small" numberOfLines={1} style={styles.shrink} testID="place-hours">{`· ${facts.open.when}`}</Text>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* What you can do, pinned to the box's bottom. RESERVE ALONE, THE
            FULL ROW (Pato, 2026-11-28, MESITA-5153: "make reserve full
            length"); Prepay over it (MESITA-5164). No Reserve, no row. Then
            Save · Share on one 8 pt grid. */}
        <View style={styles.buttons}>
          {/* PREPAY OVER RESERVE (Pato, 2026-11-29, MESITA-5164: "on top of
              reserve put the prepay green button"); no Credits on the card. */}
          {map && (prepay || reservable) ? (
            // RESERVE | PREPAY ON ONE ROW (Pato's sketch, MESITA-5171).
            <View style={styles.actions} testID="map-offer-row">
              {reservable ? reserveButton(place.name, onReserve ?? onOpen, marks, holding) : null}
              {prepay ? prepayButton(place.name, prepay, onPrepay ?? onOpen, marks) : null}
            </View>
          ) : null}
          {likes ? <LikesBar likes={likes} /> : null}
          {/* RESERVE | DISCOUNTS ON ONE ROW, WORDS ONLY (MESITA-5348, the
              web's): two equal halves, one alone takes the row; no "+N%"
              box. "Discounts" from MESITA-6547; "Buy Credits" under
              MESITA-5539; "Prepay" before. */}
          {!map && (prepay || reservable) ? (
            <View style={styles.actions} testID="offer-row">
              {reservable ? reserveButton(place.name, onReserve ?? onOpen, marks, holding) : null}
              {prepay ? prepayButton(place.name, prepay, onPrepay ?? onOpen, marks) : null}
            </View>
          ) : null}
          {onGenerate && google ? (
            <View style={styles.actions}>
              <CardButton icon="sparkles" label="Create" spoken={`Create ${place.name} on Mesita`} onPress={onGenerate} />
            </View>
          ) : (
            <View style={styles.actions}>
              <CardButton
                icon={saved ? "heart-filled" : "heart"}
                label={saved ? "Liked" : "Like"}
                spoken={i18n.t(saved ? "place.spoken.unfavorite" : "place.spoken.favorite", { place: place.name })}
                onPress={onSave}
                on={saved}
              />
              <CardButton icon="share-2" label="Share" spoken={`Share ${place.name}`} onPress={onShare} />
            </View>
          )}
        </View>
      </Pressable>
    </View>
  );
}

/** `marks` false: the word alone, sharing the row with Discounts (MESITA-5539). */
function reserveButton(name: string, onPress: () => void, marks = true, table: CardTable | null = null) {
  const spoken = table
    ? i18n.t("place.spoken.tableAt", { label: table.label, place: name, when: table.when })
    : i18n.t("place.spoken.reserveAt", { place: name });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} style={[styles.reserve, styles.flex, !marks && styles.wordOnly]}>
      {marks ? <Icon strokeWidth={2} name="calendar-check" size={16} color={colors.onInk} /> : null}
      <Text numberOfLines={1} adjustsFontSizeToFit={table !== null} minimumFontScale={0.75} style={styles.reserveWord}>
        {table ? table.label : "Reserve"}
      </Text>
    </Pressable>
  );
}

/** The word only, no "+N%" box (MESITA-5348).
 *  `marks` false: no discounts mark either, sharing the row with Reserve
 *  (MESITA-5539, the web's PlaceBannerRow): "Discounts" with its mark fits
 *  half the row on a 375 pt phone; the word alone ("Descuentos" is as long
 *  as "Buy Credits" was) shrinks before it clips on a narrower phone or with
 *  larger system type (MESITA-6547). */
function prepayButton(name: string, prepay: { words: string; word: string; pct: number }, onPress: () => void, marks = true) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={i18n.t("place.spoken.wordsAt", { words: prepay.words, place: name })} onPress={onPress} style={[styles.reserve, styles.prepay, styles.tight, styles.flex, !marks && styles.wordOnly]}>
      {/* Words only, with the Pay page's discounts mark (MESITA-5348). */}
      {marks ? <Icon strokeWidth={2} name="badge-percent" size={16} color={colors.onPrepay} /> : null}
      <Text numberOfLines={1} adjustsFontSizeToFit={!marks} minimumFontScale={0.75} style={[styles.reserveWord, styles.onPrepay, !marks && styles.shrink]}>
        {prepay.word}
      </Text>
    </Pressable>
  );
}

type ButtonProps = { icon: IconName; label: string; spoken: string; onPress: () => void; on?: boolean };

/** The web's CardActions button on Home: white with a hairline (MESITA-4432).
 *  `on`: Saved, black with white words (the web's, MESITA-5310). */
function CardButton({ icon, label, spoken, onPress, on = false }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      hitSlop={{ top: 6, bottom: 6 }}
      onPress={onPress}
      style={({ pressed }) => [styles.button, on && styles.buttonOn, pressed && styles.pressed]}
    >
      <Icon strokeWidth={2} name={icon} size={14} color={on ? colors.onInk : colors.ink} />
      <Text role="small" numberOfLines={1} style={on ? styles.wordOn : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row" },
  flex: { flex: 1 },
  // Search's map card: photo 5, info 8 (MESITA-5175).
  five: { flex: 5 },
  eight: { flex: 8 },
  photoBox: {
    flex: 1,
    overflow: "hidden",
    borderTopLeftRadius: radius["2xl"],
    borderBottomLeftRadius: radius["2xl"],
    backgroundColor: colors.fill,
  },
  square: { width: "100%", aspectRatio: 1 },
  placeholder: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  emoji: { ...text["4xl"], lineHeight: text["4xl"].fontSize },
  initial: { ...text["2xl"], lineHeight: text["2xl"].fontSize, fontWeight: weight.bold, letterSpacing: text["2xl"].fontSize * tracking.tight },
  // The info box spends 1 of border and 8 of padding on its right: the
  // same inset here makes the pill exactly Save's width.
  premierRow: { position: "absolute", top: STEP, left: STEP, right: STEP + 1, flexDirection: "row", gap: STEP },
  // SEARCH'S MAP CARD: ACROSS THE PHOTO'S TOP (Pato, 2026-11-29,
  // MESITA-5205: "maybe the premier tag here must be 100% wide"), 8 in on
  // both sides. It was Save's width (MESITA-5186), and before that ran along
  // the photo's bottom (MESITA-5171).
  premierMap: { position: "absolute", top: STEP, left: 0, right: 0, flexDirection: "row" },
  premierMapPill: { marginHorizontal: STEP },
  premier: {
    flex: 1,
    height: BUTTON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.offerBox,
    borderRadius: radius.lg,
    backgroundColor: colors.premierGold,
  },
  premierWord: { ...text.sm, fontWeight: weight.semibold, color: colors.onPremier },
  // Reserve's box (styles.reserve), black (MESITA-5144).
  prepay: { backgroundColor: colors.prepay },
  onPrepay: { color: colors.onPrepay },
  tight: { gap: 2 },
  // The word alone: 3 in, the web's BANNER_CELL, so "Descuentos" has the half.
  wordOnly: { paddingHorizontal: 3 },
  info: {
    flex: 1,
    gap: STEP,
    padding: STEP,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderLeftWidth: 0,
    borderColor: colors.border,
    borderTopRightRadius: radius["2xl"],
    borderBottomRightRadius: radius["2xl"],
  },
  words: { gap: 2 },
  // 16 px, leading-snug (1.375), semibold, tracking-tight.
  name: { ...text.base, lineHeight: text.base.fontSize * leading.snug, fontWeight: weight.semibold, letterSpacing: text.base.fontSize * tracking.tight },
  shrink: { flexShrink: 1 },
  line: { flexDirection: "row", alignItems: "center", gap: 4 },
  pair: { flexDirection: "row", alignItems: "center", gap: 2 },
  buttons: { marginTop: "auto", gap: STEP },
  reserve: {
    height: BUTTON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: STEP,
    borderRadius: radius.lg,
    backgroundColor: colors.reserve,
  },
  reserveWord: { ...text.xs, fontWeight: weight.semibold, color: colors.onInk },
  actions: { flexDirection: "row", gap: STEP },
  button: {
    flex: 1,
    height: BUTTON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: STEP,
    borderRadius: radius.lg,
    // Light grey, no hairline (MESITA-5259, the web's CardActions).
    backgroundColor: colors.cardButton,
  },
  buttonOn: { backgroundColor: colors.ink },
  wordOn: { color: colors.onInk },
  /** The web's active:scale-[0.99] on the card's buttons. */
  pressed: { transform: [{ scale: 0.99 }] },
});
