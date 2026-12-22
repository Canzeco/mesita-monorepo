import { Image } from "expo-image";
import { type ReactNode, useEffect, useState } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { businessColors as colors, radius, space, weight } from "@/theme";
import { useT } from "@/lib/i18n/useT";

// THE BUSINESS SIDE MENU (the web's BusinessShell drawer, MESITA-6327):
// 288pt from the left over a 40% scrim, in 200ms. Ink for everyone
// (MESITA-6536, MESITA-6782): the word, with no Beta tag (the web's MESITA-7465); the place
// as one box one step lighter that is itself the switch (MESITA-6852: no Switch place pill); then the rows in one
// list with no titles (Pato, 2026-12-16, MESITA-7177), the open page a soft grey pill; at the foot the
// account (MESITA-6720) in the SAME box as the place: its photo or initials, its name, a chevron, and nothing
// under it (Pato, 2026-12-22, MESITA-7671: "leave only the account… same size as the place box… it looks like
// Frankenstein"). One set of sizes, the web's: a box is a row on the card's ground, 44pt tall, a 28pt mark over the
// icons' 24pt column, the row's words, a 16pt chevron; 12pt side padding and gaps everywhere. A row, a box, the
// scrim or Android's Back closes it; the page behind takes no touch.

const MENU_WIDTH = 288;
const SLIDE_MS = 200;
/** The design system's `size-row`: every row, and every line of a box. */
const ROW = 44;

/** `onPress` null: no place is chosen, so the row is greyed and inert.
 *  `badge` (MESITA-6729, Commerce's "Activate") is the web's pink pill with
 *  white words (MESITA-7500, MESITA-7572). */
export type MenuItem = {
  key: string;
  label: string;
  icon: IconName;
  active: boolean;
  dot?: string;
  badge?: string;
  /** The page waits for payments (MESITA-7102): a padlock; the row still opens. */
  locked?: boolean;
  /** Live bids now: a wine round count. */
  live?: number;
  /** The account's face: the photo, else the initials, as its box's mark. */
  face?: { photo: string | null; initials: string };
  onPress: (() => void) | null;
};

export type MenuPlace = { name: string; role: string | null; photo: string | null; hasPlace: boolean; active: boolean; onPress: () => void };

type Props = {
  open: boolean;
  onClose: () => void;
  onWordmark: () => void;
  place: MenuPlace;
  rows: MenuItem[];
  account: MenuItem;
};

export function SideMenu({ open, onClose, onWordmark, place, rows, account }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [slide] = useState(() => new Animated.Value(0));
  // Mounted while open or sliding out.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    Animated.timing(slide, { toValue: open ? 1 : 0, duration: SLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (finished && !open) setShown(false);
    });
  }, [open, slide]);
  const close = (go: (() => void) | null) => () => {
    if (!go) return;
    onClose();
    go();
  };
  return (
    <Modal visible={shown} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: slide }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.closeMenu")} onPress={onClose} style={[StyleSheet.absoluteFill, styles.scrim]} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        accessibilityLabel={t("app.label.menu")}
        style={[
          styles.drawer,
          { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.md },
          { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-MENU_WIDTH, 0] }) }] },
        ]}
      >
        <Pressable accessibilityRole="link" accessibilityLabel={t("app.label.mesitaBeta")} onPress={close(onWordmark)} style={styles.wordmark}>
          <Text role="wordmark" style={styles.onInk}>
            Mesita
          </Text>
        </Pressable>
        <ScrollView style={styles.groups} contentContainerStyle={styles.groupsInner} showsVerticalScrollIndicator={false}>
          {/* The place is one box, the switch itself (MESITA-6852): photo, name, a chevron, and
              your role under a hairline on a place that is not yours, as the web draws it. */}
          <Box
            label={place.hasPlace ? t("app.label.switchPlace", { name: place.name }) : t("app.label.places")}
            active={place.active}
            onPress={close(place.onPress)}
            mark={<PlacePhoto photo={place.photo} size={MARK} />}
            name={place.name}
            under={place.role}
          />
          <View style={styles.group}>
            {rows.map((row) => (
              <Row key={row.key} row={row} onPress={row.onPress ? close(row.onPress) : null} />
            ))}
          </View>
        </ScrollView>
        {/* The foot (MESITA-6720, Pato: "just call it Account"): the place's box again, one row
            (MESITA-7671); the switch to Mesita lives on Account. */}
        <View style={styles.foot}>
          <Box
            label={account.label}
            active={account.active}
            onPress={account.onPress ? close(account.onPress) : undefined}
            mark={account.face ? <Face face={account.face} /> : <Icon name={account.icon} size={20} color={colors.onInk} />}
            name={account.label}
          />
        </View>
      </Animated.View>
    </Modal>
  );
}

const MARK = 28;

/** The one box of the menu (MESITA-7671): the place on top, the account at the foot. A row with a
 *  ground: mark, name, chevron; `under` adds a second row below a hairline. */
function Box({ label, active, onPress, mark, name, under = null }: { label: string; active: boolean; onPress?: () => void; mark: ReactNode; name: string; under?: string | null }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={under ? `${label}, ${under}` : label} accessibilityState={{ selected: active }} onPress={onPress} style={({ pressed }) => [styles.box, pressed && styles.pressed]}>
      <View style={styles.boxLine}>
        <View style={styles.mark}>{mark}</View>
        <Text role="rowText" numberOfLines={1} style={[styles.flex, styles.onInk, styles.on]}>
          {name}
        </Text>
        <Icon name="chevron-right" size={16} color={colors.onMenuSoft} strokeWidth={2.5} />
      </View>
      {under ? (
        <View style={[styles.boxLine, styles.boxUnder]}>
          <View style={styles.iconSlot} />
          <Text role="rowText" numberOfLines={1} style={[styles.flex, styles.onInkSoft]}>
            {under}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** The account's face, 28pt round: Google's photo, else the initials. */
function Face({ face }: { face: { photo: string | null; initials: string } }) {
  if (face.photo) return <Image source={{ uri: face.photo }} style={styles.face} contentFit="cover" accessibilityIgnoresInvertColors />;
  return (
    <View style={[styles.face, styles.initials]}>
      <Text role="caption" maxFontSizeMultiplier={1} style={[styles.onInk, styles.initialsText]}>
        {face.initials}
      </Text>
    </View>
  );
}

/** Every row one size (MESITA-3153, MESITA-7671): 44pt, the row's words, a 20pt icon in a 24pt
 *  column, 12pt gaps and side padding. The open page: the grey pill, the heavier icon and word. */
function Row({ row, onPress }: { row: MenuItem; onPress: (() => void) | null }) {
  const t = useT();
  const inner = (
    <>
      <View style={styles.iconSlot}>
        <Icon name={row.icon} size={20} color={colors.onInk} strokeWidth={row.active ? 2.5 : 1.75} />
      </View>
      <Text role="rowText" numberOfLines={1} style={[styles.flex, styles.onInk, row.active && styles.on]}>
        {row.label}
      </Text>
      {row.live ? (
        <View style={styles.live}>
          <Text role="button" maxFontSizeMultiplier={1} style={[styles.onInk, styles.liveCount]}>
            {row.live}
          </Text>
        </View>
      ) : null}
      {row.badge ? (
        <View style={styles.news}>
          <Text role="status" maxFontSizeMultiplier={1} style={styles.onInk}>
            {row.badge}
          </Text>
        </View>
      ) : null}
      {row.locked ? <Icon name="lock" size={16} color={colors.onMenuSoft} strokeWidth={2.5} /> : null}
      {row.dot ? <View style={styles.dot} /> : null}
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={t("app.label.chooseAPlaceFirst", { label: row.label })} accessibilityState={{ disabled: true }} style={[styles.row, styles.off]}>
        {inner}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={row.locked ? t("app.label.locked", { label: row.label }) : row.dot ? `${row.label}: ${row.dot}` : row.badge ? `${row.label}: ${row.badge}` : row.live ? t("app.label.live", { label: row.label, live: row.live }) : row.label}
      accessibilityState={{ selected: row.active }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, (row.active || pressed) && styles.pill]}
    >
      {inner}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: colors.menuScrim },
  drawer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: MENU_WIDTH,
    paddingHorizontal: space.md,
    borderRightWidth: 1,
    borderRightColor: colors.menuLine,
    backgroundColor: colors.menuGround,
  },
  wordmark: { flexDirection: "row", alignItems: "center", height: 40, paddingHorizontal: space.md, marginBottom: space.xl, alignSelf: "flex-start" },
  groups: { flex: 1 },
  groupsInner: { gap: 2, paddingVertical: 2 },
  // A box is a row on the card's ground: the 28pt mark hangs 2pt off each side of the icons' 24pt column.
  box: { borderRadius: radius.xl, backgroundColor: colors.menuCard },
  pressed: { opacity: 0.7 },
  boxLine: { height: ROW, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md },
  boxUnder: { borderTopWidth: 1, borderTopColor: colors.menuLine },
  mark: { width: MARK, height: MARK, marginHorizontal: -2, alignItems: "center", justifyContent: "center" },
  onInk: { color: colors.onInk },
  onInkSoft: { color: colors.onMenuSoft },
  group: { marginTop: space.lg, gap: 2 },
  face: { width: MARK, height: MARK, borderRadius: MARK / 2, overflow: "hidden" },
  initials: { alignItems: "center", justifyContent: "center", backgroundColor: colors.menuPill },
  initialsText: { fontWeight: weight.bold },
  row: { height: ROW, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, borderRadius: radius.xl },
  pill: { backgroundColor: colors.menuRow },
  live: { minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, borderRadius: radius.full, backgroundColor: colors.wine },
  news: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.full, backgroundColor: colors.brand },
  liveCount: { fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  iconSlot: { width: 24, alignItems: "center" },
  flex: { flex: 1, minWidth: 0 },
  on: { fontWeight: weight.semibold },
  off: { opacity: 0.4 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.onMenuSoft },
  foot: { marginTop: space.lg },
});
