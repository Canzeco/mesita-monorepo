import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useCapabilities } from "@/features/auth";
import i18n from "@/lib/i18n/config";
import { notePremierAd } from "@/lib/track";
import { colors, motion, radius, space, text, tracking, type, weight } from "@/theme";

import { bonusPctWords, type CardBonus } from "@/generated/shared/lib/offers";

import { cardBonusesOf, factsOf, networksOf, placeholderOf, type CatalogPlace } from "../model";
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
  /** Buy Bonus's tap: the place's buy page; the place opens when absent. */
  onPrepay?: () => void;
  /** Bid Bonus's tap: the bid page; the place opens when absent. */
  onBid?: () => void;
  /** The temporary score label (Discovery's Score overlay switch, MESITA-4757). */
  showScores?: boolean;
  ad?: boolean;
  rank?: Rank | null;
  /** Search's map card (MESITA-5171): PHOTO 5, INFO 8 and shorter
   *  (MESITA-5175): no square, a one-line name, two fact lines (kind;
   *  distance · Open or Closed), Reserve alone, no Like or Share. */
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
 *
 * THE BONUS BUTTONS SIT UNDER RESERVE, IN ITS COLUMN (Pato, 2026-12-22,
 * MESITA-7673; never a strip under the photo, as MESITA-7659 drew them),
 * with Reserve's width, height, corner and gap: "+20% Buy Bonus" green with
 * dark words at the left, "+30% Bid Bonus" blue with white words at the
 * right, each the best bonus the place really offers now. Two are equal
 * halves, and a half says "Buy" or "Bid" alone: the full label does not
 * fit there. One alone takes the column and says "Buy Bonus". No vouchers,
 * no Buy; no bids, no Bid; neither, no row. No Pay Bill on a card. Reserve
 * is black. A Premier place wears a pink pill beside its name, never on the
 * photo.
 *
 * THE NETWORK COUNTERS, ONE SMALL GREY LINE (Pato, 2026-12-22, MESITA-7687),
 * under the facts and over Reserve: each network's mark and its followers in
 * short ("116K"), a dot between. A place with none draws no line.
 */
export function PlaceCard({ place, saved, onOpen, onSave, onShare, onGenerate, onReserve, onPrepay, onBid, showScores = false, ad = false, rank = null, map = false, likesBar = false, table = null }: Props) {
  const t = useT();
  // MESITA-7700: a product Mesita switched off draws nothing on a card: no
  // Reserve, no bonus buttons, no Premier pill. A table already booked stays
  // (MESITA-7724).
  const caps = useCapabilities();
  const facts = factsOf(place);
  const bonuses = caps.payments ? cardBonusesOf(place) : [];
  const networks = networksOf(place);
  const google = place.googleOnly === true;
  // A LIVE TABLE SAYS ITS STATUS (MESITA-4453): the red half names it, and
  // shows even if the place stopped taking reservations since.
  const holding = google ? null : table;
  const reservable = holding !== null || (!google && caps.reservations && place.reservable === true);
  const placeholder = placeholderOf(place);
  // SOCIAL PROOF ON TOP, ALWAYS (MESITA-5348, the web's): over Reserve.
  const likes = likesBar && !map && !google ? (place.likes ?? null) : null;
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
      </Pressable>

      <Pressable accessible={false} onPress={open} style={[styles.info, map && styles.eight, map && styles.infoMap]}>
        <View style={styles.words}>
          {/* PREMIER: A PINK PILL BESIDE THE NAME (MESITA-7659), dark words,
              one line; the name is what gets cut. */}
          <View style={styles.nameRow}>
            <Text numberOfLines={map ? 1 : 2} style={[styles.name, styles.shrink]}>
              {place.name}
            </Text>
            {place.isPremier && caps.premier ? (
              <View style={styles.premier}>
                <Text numberOfLines={1} style={styles.premierWord}>{`★ ${placeWord("wordPremier")}`}</Text>
              </View>
            ) : null}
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
          {networks.length > 0 ? (
            <View style={styles.networks} testID="place-networks">
              {networks.map((n, i) => (
                <View key={n.key} style={styles.pair} accessible accessibilityLabel={`${n.key === "instagram" ? "Instagram" : "Facebook"} ${n.count}`}>
                  {i > 0 ? <Text style={styles.networkWord}>· </Text> : null}
                  <Icon strokeWidth={2} name={n.key} size={12} color={colors.muted} />
                  <Text numberOfLines={1} style={styles.networkWord}>{` ${n.count}`}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {/* What you can do, pinned to the box's bottom: the like bar, then
            RESERVE ALONE, THE FULL ROW, BLACK (MESITA-5153, MESITA-7659),
            the bonus buttons under it (MESITA-7673), then Like · Share on
            one 8 pt grid. No Reserve, no row. */}
        <View style={styles.buttons}>
          {likes && !map ? <LikesBar likes={likes} /> : null}
          {reservable ? (
            <View style={styles.actions} testID={map ? "map-offer-row" : "offer-row"}>
              {reserveButton(place.name, onReserve ?? onOpen, holding, true)}
            </View>
          ) : null}
          {bonuses.length > 0 ? (
            <View style={styles.actions} testID="bonus-row">
              {bonuses.map((bonus) => bonusButton(place.name, bonus, (bonus.key === "buy" ? onPrepay : onBid) ?? onOpen, bonuses.length > 1))}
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

/** A BONUS BUTTON (MESITA-7673): Reserve's capsule, the percent the big
 *  part, the label smaller on the same baseline, centred. Green with dark
 *  words for Buy, blue with white words for Bid. `half`: it shares the row,
 *  so the label is its first word alone ("Buy", "Bid"). */
function bonusButton(name: string, bonus: CardBonus, onPress: () => void, half: boolean) {
  const buy = bonus.key === "buy";
  const label = placeWord(buy ? "wordBuyBonus" : "wordBidBonus");
  const ink = buy ? styles.onBuy : styles.onBid;
  return (
    <Pressable
      key={bonus.key}
      accessibilityRole="button"
      accessibilityLabel={placeWord(buy ? "wordBuyBonusSpoken" : "wordBidBonusSpoken", { place: name, pct: bonus.pct })}
      onPress={onPress}
      style={({ pressed }) => [styles.bonus, buy ? styles.bonusBuy : styles.bonusBid, pressed && styles.pressed]}
      testID={`bonus-${bonus.key}`}
    >
      <Text numberOfLines={1} style={[styles.bonusPct, ink]}>{bonusPctWords(bonus.pct)}</Text>
      <Text numberOfLines={1} style={[styles.bonusWord, ink, styles.shrink]}>
        {half ? label.split(" ")[0] : label}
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
  // The price tier: the place's signs dark, the unused ones faint.
  priceOn: { color: colors.priceSign, fontWeight: weight.semibold },
  priceOff: { color: colors.priceSignOff, fontWeight: weight.semibold },
  // The network counters: one small grey line, a card's smallest words.
  networks: { flexDirection: "row", alignItems: "center", gap: space.xs, overflow: "hidden" },
  networkWord: { ...text.xs, color: colors.muted, fontVariant: ["tabular-nums"] },
  // A bonus button: Reserve's capsule, the words on one baseline.
  bonus: { flex: 1, minWidth: 0, height: BUTTON, flexDirection: "row", alignItems: "baseline", justifyContent: "center", gap: 4, paddingHorizontal: 3, borderRadius: radius.full },
  bonusBuy: { backgroundColor: colors.prepay },
  bonusBid: { backgroundColor: colors.bid },
  onBuy: { color: colors.onPrepay },
  onBid: { color: colors.onBid },
  // The percent is the big part; the label is Reserve's word. Each takes
  // the capsule's height as its line, so the baseline centres.
  bonusPct: { ...text.base, lineHeight: BUTTON, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  bonusWord: { ...text.sm, lineHeight: BUTTON, fontWeight: weight.bold },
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
  // Premier: the pink pill beside the name, 20 tall, dark words.
  nameRow: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  premier: { flexShrink: 0, height: 20, marginTop: 2, justifyContent: "center", paddingHorizontal: space.sm, borderRadius: radius.full, backgroundColor: colors.reserve },
  premierWord: { ...text.xs, fontWeight: weight.semibold, color: colors.ink },
  // BLACK ON THE MAP (MESITA-7136): white words.
  black: { backgroundColor: colors.ink },
  onBlack: { color: colors.onInk },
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
  // The system's small capsule; Reserve wears it black (styles.black).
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
