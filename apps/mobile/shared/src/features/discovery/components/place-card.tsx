import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon, PremierSeal, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import i18n from "@/lib/i18n/config";
import { notePremierAd } from "@/lib/track";
import { colors, motion, radius, space, text, tracking, type, weight } from "@/theme";

import { cardOffers, factsOf, placeholderOf, type CatalogPlace } from "../model";
import { LikesBar } from "./likes-bar";
import { ScoreLabel, type Rank } from "./score-label";
import { useT } from "@/lib/i18n/useT";
import { placeWord } from "@/lib/i18n/place-catalog";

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

/** The design system's small capsule (size-button-small, 30; MESITA-7519). */
const BUTTON = 30;
/** The map card's tighter step: it sits over the map, 8 in. */
const STEP = space.sm;

/**
 * One place, the design system's PlaceCard (assets/design-system/build.py,
 * MESITA-7519): a white card with a hairline and a 22 corner, the photo
 * square on the left, the info box on the right, touching. The square is the row's minimum; the info side
 * grows with its facts and buttons and the photo stretches with it
 * (MESITA-5024). The whole info box opens the place; Reserve, Save and Share
 * catch their own taps.
 */
export function PlaceCard({ place, saved, onOpen, onSave, onShare, onGenerate, onReserve, onPrepay, showScores = false, ad = false, rank = null, map = false, likesBar = false, table = null }: Props) {
  const t = useT();
  const facts = factsOf(place);
  const prepay = cardOffers(place)[0] ?? null;
  const google = place.googleOnly === true;
  // A LIVE TABLE SAYS ITS STATUS (MESITA-4453): the red half names it, and
  // shows even if the place stopped taking reservations since.
  const holding = google ? null : table;
  const reservable = !google && (place.reservable === true || holding !== null);
  const placeholder = placeholderOf(place);
  // TWO SLOTS, THE EMPTY ONE IS SOCIAL PROOF (Pato, 2026-11-30, MESITA-5248,
  // the web's PlaceRowCard): Prepay (green) and Reserve (red) each own a
  // slot; when either is missing, the grey "like this" bar takes it.
  // SOCIAL PROOF ON TOP, ALWAYS (MESITA-5348, the web's): over Reserve | Prepay.
  const likes = likesBar && !map && !google ? (place.likes ?? null) : null;
  // BOTH WEAR THEIR MARK, ALWAYS (MESITA-6749, Pato 2026-12-11: "both
  // discounts and reserve must have icons", the web's SearchRowButtons): the
  // calendar check on Reserve, the percent badge on Discounts, even sharing
  // the row. It reverses MESITA-5539's words-only pair; the words shrink
  // before they clip. The green word is `place.cardOffer` (MESITA-6547).
  // An ad slot opened is a tap (MESITA-4460, the deleted web guest app's openCard); once per launch.
  const open = () => {
    if (ad) notePremierAd(place.id, "tap");
    (google ? onGenerate : onOpen)?.();
  };
  return (
    <View style={[styles.card, map && styles.flex, map && styles.cardMap]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={google ? t("home.label.createOnMesita", { name: place.name }) : i18n.t("place.spoken.open", { place: place.name })}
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
              <Text style={styles.initial}>
                {placeholder.text}
              </Text>
            )}
          </View>
        )}
        {showScores ? <ScoreLabel area={place.area ?? null} ad={ad} lane={place.lane ?? undefined} rank={rank} /> : null}
        {/* PREMIER: THE SYSTEM'S GOLD CAPSULE ON THE PHOTO'S TOP LEFT
            (MESITA-7519); it says "Premier" (MESITA-7229) and keeps its seal,
            so gold is never the only signal. */}
        {place.isPremier ? (
          <View style={styles.premier} pointerEvents="none">
            <PremierSeal size={14} color={colors.offerBox} check={colors.onInk} />
            <Text style={styles.premierWord}>{placeWord("wordPremier")}</Text>
          </View>
        ) : null}
      </Pressable>

      <Pressable accessible={false} onPress={open} style={[styles.info, map && styles.eight, map && styles.infoMap]}>
        <View style={styles.words}>
          <Text numberOfLines={map ? 1 : 2} style={styles.name}>
            {place.name}
          </Text>
          {facts.price || facts.kind ? (
            <View style={styles.line}>
              {facts.price ? (
                <Text role="small" tone="muted" testID="place-price">
                  {facts.price}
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
          {facts.distance || (map && facts.open) ? (
            <View style={styles.line}>
              {/* No Google stars (MESITA-6802). */}
              {facts.distance ? (
                <View style={styles.pair}>
                  <Icon strokeWidth={2} name="navigation-filled" size={14} color={colors.muted} />
                  <Text role="small" tone="muted" numberOfLines={1}>
                    {facts.distance}
                  </Text>
                </View>
              ) : null}
              {map && facts.open && facts.distance ? <Text role="small" tone="muted">·</Text> : null}
              {map && facts.open ? (
                <Text role="small" numberOfLines={1} style={facts.open.now ? styles.open : styles.closed}>
                  {facts.open.now ? t("app.label.open") : t("home.label.closed")}
                </Text>
              ) : null}
            </View>
          ) : null}
          {facts.open && !map ? (
            <View style={styles.line}>
              <Icon strokeWidth={2} name="clock" size={14} color={colors.muted} />
              {/* OPEN IN THE SYSTEM'S POSITIVE GREEN, CLOSED MUTED (MESITA-7519). */}
              <Text role="small" style={facts.open.now ? styles.open : styles.closed}>{facts.open.now ? t("app.label.open") : t("home.label.closed")}</Text>
              {facts.open.when ? (
                <Text role="small" tone="muted" numberOfLines={1} style={styles.shrink} testID="place-hours">{`· ${facts.open.when}`}</Text>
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
              {/* BLACK ON THE MAP (Pato, MESITA-7136), as on mesita.ai's map cards: red and
                  green stay Home's and the place page's. */}
              {reservable ? reserveButton(place.name, onReserve ?? onOpen, holding, true) : null}
              {prepay ? prepayButton(place.name, prepay, onPrepay ?? onOpen, true) : null}
            </View>
          ) : null}
          {likes && !map ? <LikesBar likes={likes} /> : null}
          {/* RESERVE | DISCOUNTS ON ONE ROW, WORDS ONLY (MESITA-5348, the
              web's): two equal halves, one alone takes the row; no "+N%"
              box. "Discounts" from MESITA-6547; "Buy Credits" under
              MESITA-5539; "Prepay" before. */}
          {!map && (prepay || reservable) ? (
            <View style={styles.actions} testID="offer-row">
              {reservable ? reserveButton(place.name, onReserve ?? onOpen, holding, true) : null}
              {prepay ? prepayButton(place.name, prepay, onPrepay ?? onOpen) : null}
            </View>
          ) : null}
          {map && !(onGenerate && google) ? null : onGenerate && google ? (
            <View style={styles.actions}>
              <CardButton icon="sparkles" label={t("home.label.add")} spoken={`Add ${place.name} to Mesita`} onPress={onGenerate} />
            </View>
          ) : (
            <View style={styles.actions}>
              <CardButton
                icon={saved ? "heart-filled" : "heart"}
                label={saved ? t("app.label.liked") : t("app.label.like")}
                spoken={i18n.t(saved ? "place.spoken.unfavorite" : "place.spoken.favorite", { place: place.name })}
                onPress={onSave}
                on={saved}
              />
              <CardButton icon="share-2" label={t("home.label.share")} spoken={`Share ${place.name}`} onPress={onShare} />
            </View>
          )}
        </View>
      </Pressable>
    </View>
  );
}

/** The calendar check and the word, or a live table's status (MESITA-6749). */
function reserveButton(name: string, onPress: () => void, table: CardTable | null = null, black = false) {
  const spoken = table
    ? i18n.t("place.spoken.tableAt", { label: table.label, place: name, when: table.when })
    : i18n.t("place.spoken.reserveAt", { place: name });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} style={[styles.reserve, black && styles.black, styles.flex, styles.snug]}>
      <Icon strokeWidth={2} name="calendar-check" size={14} color={black ? colors.onInk : colors.ink} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.reserveWord, black && styles.onBlack, styles.shrink]}>
        {table ? table.label : i18n.t("app.label.reserve")}
      </Text>
    </Pressable>
  );
}

/** The percent badge and the word, no "+N%" box (MESITA-5348, MESITA-6749).
 *  "Descuentos" with its mark shares half the row: 3 in at the sides, and the
 *  word shrinks before it clips on a narrower phone or with larger system
 *  type (MESITA-6547). */
function prepayButton(name: string, prepay: { words: string; word: string; pct: number }, onPress: () => void, black = false) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={i18n.t("place.spoken.wordsAt", { words: prepay.words, place: name })} onPress={onPress} style={[styles.reserve, black ? styles.black : styles.prepay, styles.tight, styles.flex, styles.snug]}>
      <Icon strokeWidth={2} name="badge-percent" size={14} color={black ? colors.onInk : colors.onPrepay} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.reserveWord, black ? styles.onBlack : styles.onPrepay, styles.shrink]}>
        {prepay.word}
      </Text>
    </Pressable>
  );
}

type ButtonProps = { icon: IconName; label: string; spoken: string; onPress: () => void; on?: boolean };

/** The deleted web guest app's CardActions button on Home: white with a hairline (MESITA-4432).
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
  // THE SYSTEM'S CARD (MESITA-7519): paper, a hairline, the 22 corner
  // (radius-xl). On the grey page it wears no shadow.
  card: {
    flexDirection: "row",
    overflow: "hidden",
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radius["2xl"],
  },
  // No hairline on the map (Pato, MESITA-7387).
  cardMap: { borderWidth: 0 },
  flex: { flex: 1 },
  // Search's map card: photo 5, info 8 (MESITA-5175).
  five: { flex: 5 },
  eight: { flex: 8 },
  photoBox: { flex: 1, overflow: "hidden", backgroundColor: colors.fill },
  square: { width: "100%", aspectRatio: 1 },
  // No photo: the place's mark on ink (the system's PlaceCard).
  placeholder: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  emoji: { ...text["4xl"], lineHeight: text["4xl"].fontSize },
  initial: { ...text["4xl"], lineHeight: text["4xl"].fontSize, fontWeight: weight.bold, letterSpacing: text["4xl"].fontSize * tracking.tight, color: colors.onInk },
  // The gold capsule, 24 tall, 10 in from the photo's top left.
  premier: {
    position: "absolute",
    top: 10,
    left: 10,
    height: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: 10,
    borderRadius: radius.full,
    backgroundColor: colors.premierGold,
  },
  premierWord: { ...text.xs, fontWeight: weight.bold, color: colors.onPremier },
  prepay: { backgroundColor: colors.prepay },
  onPrepay: { color: colors.onPrepay },
  // BLACK ON THE MAP (MESITA-7136): white words.
  black: { backgroundColor: colors.ink },
  onBlack: { color: colors.onInk },
  tight: { gap: 2 },
  // 3 in, so the mark and "Descuentos" share the half.
  snug: { paddingHorizontal: 3 },
  // The system's info box: 16 in, 12 between its parts.
  info: { flex: 1, gap: space.sm, padding: space.sm },
  infoMap: { gap: STEP, padding: STEP + 1 },
  words: { gap: space.xs },
  // title-3 (20/25), semibold.
  name: { ...type.boxTitle, color: colors.ink },
  open: { color: colors.good, fontWeight: weight.semibold },
  closed: { color: colors.muted },
  shrink: { flexShrink: 1 },
  line: { flexDirection: "row", alignItems: "center", gap: space.xs },
  pair: { flexDirection: "row", alignItems: "center", gap: 2 },
  buttons: { marginTop: "auto", gap: space.sm },
  // The system's small capsule: Reserve is primary, pink with dark words.
  reserve: {
    height: BUTTON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: space.sm,
    borderRadius: radius.full,
    backgroundColor: colors.reserve,
  },
  reserveWord: { ...text.sm, fontWeight: weight.bold, color: colors.ink },
  actions: { flexDirection: "row", gap: space.sm },
  // Like and Share: grey small capsules; a liked place's Like is ink.
  button: {
    flex: 1,
    height: BUTTON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: space.sm,
    borderRadius: radius.full,
    backgroundColor: colors.cardButton,
  },
  buttonOn: { backgroundColor: colors.ink },
  wordOn: { color: colors.onInk },
  /** Pressed: the system's 0.99 press. */
  pressed: { transform: [{ scale: 0.99 }] },
});
