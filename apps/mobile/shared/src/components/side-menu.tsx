import { Image } from "expo-image";
import { useEffect, useState } from "react";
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
// as one card one step lighter that is itself the switch (MESITA-6852: no Switch place pill); then the rows in one
// list with no titles (Pato, 2026-12-16, MESITA-7177), the open page a soft grey pill; at the foot one
// Account row (MESITA-6720) wearing the account's photo or initials over one grey line of what it holds
// (MESITA-7660: "Language, notifications, sign out"), where the switch to the guest app lives. A row, the scrim or
// Android's Back closes it; the page behind takes no touch.

const MENU_WIDTH = 288;
const SLIDE_MS = 200;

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
  /** A second, grey line under the label (MESITA-7660): what the Account page holds. */
  sub?: string;
  /** The Account row's face: the photo, else the initials, in place of the icon. */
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
          {/* The place is one card, the switch itself (Pato's pick A, 2026-12-13, MESITA-6852):
              photo, name, role, and the up-down chevron that says it changes. */}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={place.hasPlace ? t("app.label.switchPlace", { name: place.name }) : t("app.label.places")}
            accessibilityState={{ selected: place.active }}
            onPress={close(place.onPress)}
            style={({ pressed }) => [styles.placeCard, pressed && styles.pressed]}
          >
            <PlacePhoto photo={place.photo} size={40} />
            <View style={styles.placeText}>
              <Text role="strong" numberOfLines={1} style={styles.onInk}>
                {place.name}
              </Text>
              <Text role="caption" numberOfLines={1} style={styles.onInkSoft}>
                {place.role ?? t("app.label.places")}
              </Text>
            </View>
            <Icon name="chevrons-up-down" size={18} color={colors.onMenuSoft} strokeWidth={2} />
          </Pressable>
          <View style={styles.group}>
            {rows.map((row) => (
              <Row key={row.key} row={row} onPress={row.onPress ? close(row.onPress) : null} />
            ))}
          </View>
        </ScrollView>
        {/* The foot (MESITA-6720, Pato: "just call it Account"): one row
            under a hairline; the switch to Mesita lives on Account. */}
        <View style={styles.foot}>
          <Row row={account} onPress={account.onPress ? close(account.onPress) : null} />
        </View>
      </Animated.View>
    </Modal>
  );
}

/** The account's face, 24pt round: Google's photo, else the initials. */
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

/** Every row one size (MESITA-3153): 44pt, 15pt words, a 20pt icon slot. The
 *  open page: the grey pill, the heavier icon and word. */
function Row({ row, onPress }: { row: MenuItem; onPress: (() => void) | null }) {
  const t = useT();
  const inner = (
    <>
      <View style={styles.iconSlot}>
        {row.face ? <Face face={row.face} /> : <Icon name={row.icon} size={20} color={colors.onInk} strokeWidth={row.active ? 2.5 : 1.75} />}
      </View>
      {row.sub ? (
        <View style={styles.flex}>
          <Text role="rowText" numberOfLines={1} style={[styles.onInk, row.active && styles.on]}>
            {row.label}
          </Text>
          <Text role="caption" numberOfLines={1} style={styles.onInkSoft}>
            {row.sub}
          </Text>
        </View>
      ) : (
        <Text role="rowText" numberOfLines={1} style={[styles.flex, styles.onInk, row.active && styles.on]}>
          {row.label}
        </Text>
      )}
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
      style={({ pressed }) => [styles.row, row.sub ? styles.tall : null, (row.active || pressed) && styles.pill]}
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
  wordmark: { flexDirection: "row", alignItems: "center", height: 40, paddingHorizontal: space.md, marginBottom: 20, alignSelf: "flex-start" },
  groups: { flex: 1 },
  groupsInner: { gap: 2, paddingVertical: 2 },
  placeCard: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 10, paddingHorizontal: space.md, borderRadius: radius["2xl"], backgroundColor: colors.menuCard },
  placeText: { flex: 1, minWidth: 0, gap: 2 },
  onInk: { color: colors.onInk },
  onInkSoft: { color: colors.onMenuSoft },
  group: { marginTop: 20, gap: 2 },
  face: { width: 24, height: 24, borderRadius: 12, overflow: "hidden" },
  initials: { alignItems: "center", justifyContent: "center", backgroundColor: colors.menuPill },
  initialsText: { fontWeight: weight.bold },
  row: { height: 44, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: radius.xl },
  tall: { height: 56 },
  pill: { backgroundColor: colors.menuRow },
  live: { minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, borderRadius: radius.full, backgroundColor: colors.wine },
  news: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.full, backgroundColor: colors.brand },
  liveCount: { fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  iconSlot: { width: 24, alignItems: "center" },
  flex: { flex: 1, minWidth: 0 },
  on: { fontWeight: weight.semibold },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.onMenuSoft },
  foot: { marginTop: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.menuLine },
});
