import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, Modal, Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Pulse } from "@/components/skeleton";
import { Text } from "@/components/text";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useT } from "@/lib/i18n/useT";
import { TEN_MIN, useMotionPrefs, useTenMinuteClock } from "@/lib/ten-minute-clock";
import { colors, pressedSoft, radius, shadow, space, tileHeight } from "@/theme";
import { mesitaRowState } from "@/generated/shared/lib/mesita-row";
import { creditsRow } from "@/generated/shared/lib/credits-row";
import { DEFAULT_CURRENCY } from "@/generated/shared/lib/money";
import { offersLabel, type OfferSlide } from "@/generated/shared/lib/offers";
import { reserveTimes } from "@/generated/shared/lib/reserve-times";
import type { PlaceDetail } from "@/generated/shared/place-detail";

// THE MESITA ROW (the web's MesitaActions in ProfileActions.tsx, MESITA-6357):
// Credits as its own long row with credit here (lib/credits-row.ts words), then Reserve · Offers. The
// row owns its 1s beat, so the screen around it never redraws on the tick.

/** The web's row beat (offer-slides.tsx ROW_TICK_MS, ROW_TICKS_PER_CHANGE):
 *  a tick a second, each box changing every two, Reserve on the even ticks
 *  and Offers on the odd. */
const TICK_MS = 1000;
const TICKS_PER_CHANGE = 2;
/** The chips' slide-up (offer-in-slow / offer-out-slow): 500ms ease-out. */
const SLIDE_MS = 500;

type Off = "reserve" | "offers";

export function OfferRow({
  place,
  loading,
  table,
  onReserve,
  onOffers,
  onCredits,
}: {
  place: PlaceDetail;
  /** The first money read is out: Offers says "…" and does nothing. */
  loading: boolean;
  table: { when: string; confirmed: boolean } | null;
  onReserve: () => void;
  onOffers: () => void;
  onCredits: () => void;
}) {
  const t = useT();
  const pt = usePlaceT();
  const { reduce, reader } = useMotionPrefs();
  // A screen reader hears the box's words: they hold still under it.
  const still = reduce || reader;
  const tick = useTick(!still);
  const clock = useTenMinuteClock();
  const [off, setOff] = useState<Off | null>(null);
  const row = mesitaRowState(place, loading);
  const times = useMemo<OfferSlide[]>(
    () =>
      row.reserve.works
        ? reserveTimes(place, clock * TEN_MIN).map((r) => ({
            key: `${r.day}-${r.time}`,
            lead: r.day,
            pill: r.time,
            pillShort: r.time,
            short: "",
            spoken: `${r.day} ${r.time}`,
            section: null,
            tone: "",
          }))
        : [],
    [place, clock, row.reserve.works],
  );
  // An offers-only place draws Offers alone, full width (MESITA-5021); Offers
  // still draws when Off, so a reservations-only place says it has none.
  const reserveLive = table !== null || row.reserve.works;
  const offersLive = row.offers.works || row.offers.loading;
  const showReserve = reserveLive || !offersLive;
  // The bonus time on the device's clock, read again every ten minutes.
  const credits = creditsRow(place.money?.balance, place.money?.currency || place.currency || DEFAULT_CURRENCY, clock * TEN_MIN);
  const creditsHere = credits ? pt(credits.here.key, credits.here.values) : "";
  const creditsBonus = credits?.bonus ? pt(credits.bonus.key, credits.bonus.values) : null;
  const offersNote = row.offers.noteKey ? pt(row.offers.noteKey) : row.offers.note;
  const tableParts = table ? table.when.split(" · ") : [];
  const tableSlide: OfferSlide | null = table
    ? { key: "table", lead: tableParts[0]?.split(" ")[0] ?? "", pill: tableParts[1] ?? tableParts[0] ?? "", pillShort: tableParts[1] ?? tableParts[0] ?? "", short: "", spoken: "", section: null, tone: "" }
    : null;

  return (
    <View style={styles.rows}>
      {credits ? (
        // A REASON TO COME BACK (the web's CreditsTile, MESITA-6380): "You
        // have MX$1,150 here", and "+MX$150 bonus ready at 21:30" under it
        // while a bonus is pending; the 52pt row in Mesita pink.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("place.creditsLabel", { amount: [creditsHere, creditsBonus].filter(Boolean).join(". ") })}
          onPress={onCredits}
          style={({ pressed }) => [styles.tile, styles.creditsRow, pressed && pressedSoft]}
        >
          <Icon strokeWidth={2.25} name="wallet" size={18} color={colors.onInk} />
          <View style={styles.creditsWords}>
            <Text role="tileValue" tone="onInk" numberOfLines={1}>{creditsHere}</Text>
            {creditsBonus ? <Text role="button" tone="onInk" numberOfLines={1}>{creditsBonus}</Text> : null}
          </View>
        </Pressable>
      ) : null}
      <View style={styles.split}>
        {showReserve ? (
          table && tableSlide ? (
            // YOUR TABLE HERE (the web's TableTile): a tick once Booked, a
            // pulsing dot while Booking, over the word; the day small over
            // the time in the red box.
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("place.spoken.yourTable", { state: table.confirmed ? "Booked" : "Booking", when: table.when })}
              onPress={onReserve}
              style={({ pressed }) => [styles.tile, pressed && pressedSoft]}
            >
              <View style={styles.lead}>
                {table.confirmed ? (
                  <Icon name="check" size={18} strokeWidth={3} color={colors.onInk} />
                ) : (
                  <View style={styles.dotBox}>
                    <Pulse on={!reduce} style={styles.dot}>
                      <View />
                    </Pulse>
                  </View>
                )}
                <Text role="button" tone="onInk" numberOfLines={1}>{table.confirmed ? "Booked" : "Booking"}</Text>
              </View>
              <View style={[styles.chip, styles.reserveChip]}>
                <Slides slides={[tableSlide]} index={0} still tone="onInk" />
              </View>
            </Pressable>
          ) : row.reserve.works ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={times.length > 0 ? t("place.spoken.reserveFrom", { count: times.length, day: times[0].lead, time: times[0].pill }) : t("place.spoken.reserve")}
              onPress={onReserve}
              style={({ pressed }) => [styles.tile, pressed && pressedSoft]}
            >
              <Lead icon="calendar-check" word="Reserve" />
              {/* Before the first times the red box stands empty. */}
              <View style={[styles.chip, styles.reserveChip]}>
                {times.length > 0 ? <Slides slides={times} index={Math.floor(tick / TICKS_PER_CHANGE) % times.length} still={still} tone="onInk" /> : null}
              </View>
            </Pressable>
          ) : (
            <OffTile icon="calendar-check" word="Reserve" label={t("place.spoken.reserveOff")} onPress={() => setOff("reserve")} />
          )
        ) : null}
        {row.offers.works ? (
          <OffersTile name={place.name} slides={row.offers.slides} tick={tick} still={still} onPress={onOffers} />
        ) : row.offers.loading ? (
          <OffTile icon="tag" word="Offers" label={t("place.spoken.offersLoading")} words="…" />
        ) : (
          <OffTile icon="tag" word="Offers" label={t("place.spoken.offersOff")} onPress={() => setOff("offers")} />
        )}
      </View>
      <OffSheet kind={off} line={off === "offers" ? offersNote : undefined} onClose={() => setOff(null)} />
    </View>
  );
}

/** The row's 1s beat; stops when the boxes hold still. */
function useTick(running: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(id);
  }, [running]);
  return tick;
}

/** The glyph over the word, 52pt wide (ROW_LEAD). */
function Lead({ icon, word }: { icon: IconName; word: string }) {
  return (
    <View style={styles.lead}>
      <Icon strokeWidth={2.25} name={icon} size={18} color={colors.onInk} />
      <Text role="button" tone="onInk" numberOfLines={1}>{word}</Text>
    </View>
  );
}

/** An Off (or loading) half: the word in the faint box. Off answers a tap
 *  with its sheet; loading does nothing. */
function OffTile({ icon, word, label, onPress, words = "Off" }: { icon: IconName; word: string; label: string; onPress?: () => void; words?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={onPress ? undefined : { disabled: true }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && pressedSoft]}
    >
      <Lead icon={icon} word={word} />
      <View style={[styles.chip, styles.offChip]}>
        <Text role="rowValue" tone="onInkSoft" numberOfLines={1}>{words}</Text>
      </View>
    </Pressable>
  );
}

/** THE OFFERS TILE (the web's OffersTile): the words move on the odd ticks;
 *  the slide under the finger holds while it is down and is the one opened.
 *  Hold on press-in, let go on press-out: no long-press handler, since a
 *  long press would fire its own action instead of the tap. */
function OffersTile({ name, slides, tick, still, onPress }: { name: string; slides: OfferSlide[]; tick: number; still: boolean; onPress: () => void }) {
  const [held, setHeld] = useState<number | null>(null);
  // Holding still, the first slide with a section (the web's useOfferSlide
  // under reduced motion, MESITA-6373), else the first.
  const live = still ? Math.max(0, slides.findIndex((s) => s.section !== null)) : slides.length > 1 ? Math.floor((tick + 1) / TICKS_PER_CHANGE) % slides.length : 0;
  const index = held ?? live;
  return (
    <Pressable
      accessibilityRole="button"
      // A screen reader hears every offer once (the web's offersLabel).
      accessibilityLabel={offersLabel(name, slides)}
      onPressIn={() => setHeld((h) => h ?? live)}
      onPressOut={() => setHeld(null)}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && pressedSoft]}
    >
      <Lead icon="tag" word="Offers" />
      <View style={[styles.chip, styles.offersChip]}>
        <Slides slides={slides} index={index} still={still || held !== null} tone="onPrepay" />
      </View>
    </Pressable>
  );
}

/** THE MOVING WORDS (the web's OfferTrack, plain): the new slide rises from
 *  below as the old one leaves upward, clipped inside the still box. */
function Slides({ slides, index, still, tone }: { slides: OfferSlide[]; index: number; still: boolean; tone: "onInk" | "onPrepay" }) {
  const [height, setHeight] = useState(0);
  const [shown, setShown] = useState<{ index: number; previous: number | null }>({ index, previous: null });
  const [progress] = useState(() => new Animated.Value(1));
  // A new slide: the old one leaves (none when holding still).
  if (shown.index !== index) setShown({ index, previous: still ? null : shown.index });
  useEffect(() => {
    if (shown.previous === null) return;
    progress.setValue(0);
    const run = Animated.timing(progress, { toValue: 1, duration: SLIDE_MS, easing: Easing.out(Easing.ease), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, progress]);
  const onLayout = (e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height);
  const moving = shown.previous !== null && height > 0;
  const incoming = moving ? { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] } : null;
  const outgoing = { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }) }] };
  const current = slides[shown.index] ?? slides[0];
  const before = shown.previous !== null ? slides[shown.previous] : undefined;
  return (
    <View style={styles.track} onLayout={onLayout} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {moving && before ? (
        <Animated.View style={[StyleSheet.absoluteFill, styles.words, outgoing]}>
          <Words slide={before} tone={tone} />
        </Animated.View>
      ) : null}
      {current ? (
        <Animated.View style={[StyleSheet.absoluteFill, styles.words, incoming]}>
          <Words slide={current} tone={tone} />
        </Animated.View>
      ) : null}
    </View>
  );
}

/** A slide's words: the small caps over the value (TODAY / 20:30, PREPAY
 *  MX$200 / +30% Bonus), or the stacked offer (Prepay +30% / BONUS). Both
 *  lines truncate; neither shrinks. */
function Words({ slide, tone }: { slide: OfferSlide; tone: "onInk" | "onPrepay" }) {
  if (slide.stacked) {
    return (
      <>
        <Text role="rowValue" tone={tone} numberOfLines={1}>{slide.stacked.top}</Text>
        <Text role="tileKicker" tone={tone} numberOfLines={1} style={styles.under}>{slide.stacked.under}</Text>
      </>
    );
  }
  return (
    <>
      {slide.lead ? <Text role="tileKicker" tone={tone} numberOfLines={1} style={styles.over}>{slide.lead}</Text> : null}
      <Text role="rowValue" tone={tone} numberOfLines={1}>{slide.pillShort}</Text>
    </>
  );
}

/** The web's Off sheet (OffTileSheet.tsx): a centred card on black at 40%,
 *  the title, one line why, Close. A tap outside or Back closes it. */
function OffSheet({ kind, line, onClose }: { kind: Off | null; line?: string; onClose: () => void }) {
  const pt = usePlaceT();
  const title = kind === "reserve" ? "Reserve" : "Offers";
  const text = kind ? (line ?? pt(kind === "reserve" ? "offReserve" : "offOffers")) : "";
  return (
    <Modal visible={kind !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View accessibilityViewIsModal accessibilityLabel={`${title}: ${text}`} style={styles.card}>
          <Text role="heading">{title}</Text>
          <Text role="sheetBody" tone="muted">{text}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.close, pressed && pressedSoft]}>
            <Text role="label" tone="onInk">Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  rows: { gap: space.sm },
  split: { flexDirection: "row", gap: space.sm },
  // The web's ROW_TILE: the 52pt grey tile, a 6pt frame and 6pt gap.
  tile: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "stretch", backgroundColor: colors.tile, borderRadius: radius.lg, height: tileHeight, padding: 6, gap: 6 },
  lead: { width: 52, alignItems: "center", justifyContent: "center", gap: 4 },
  // The value box, rounded-md inside the frame (ROW_CHIP).
  chip: { flex: 1, minWidth: 0, borderRadius: radius.md, overflow: "hidden", alignItems: "center", justifyContent: "center", paddingHorizontal: space.xs },
  reserveChip: { backgroundColor: colors.reserve },
  offersChip: { backgroundColor: colors.prepay },
  // The Credits row: pink edge to edge, the glyph then the words (MESITA-6380).
  creditsRow: { backgroundColor: colors.credits, alignItems: "center", paddingHorizontal: space.md, gap: space.md },
  creditsWords: { flex: 1, minWidth: 0, justifyContent: "center", gap: 2 },
  offChip: { backgroundColor: colors.onPhotoFill },
  track: { alignSelf: "stretch", flex: 1 },
  words: { alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  over: { marginBottom: 2 },
  under: { marginTop: 2 },
  dotBox: { height: 18, justifyContent: "center" },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.onInk },
  scrim: { flex: 1, backgroundColor: colors.menuScrim, alignItems: "center", justifyContent: "center", padding: space.xl },
  card: { width: "100%", maxWidth: 384, backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: 20, gap: space.md, boxShadow: shadow.xl },
  close: { height: 44, borderRadius: radius.xl, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", marginTop: space.md },
});
