import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BetaTag } from "@/components/beta-tag";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { StatusBox } from "@/components/status-box";
import { businessColors as colors, radius, space, type as roles, weight } from "@/theme";

// THE BUSINESS SIDE MENU (the web's BusinessShell drawer, MESITA-6327):
// 288pt from the left over a 40% scrim, in 200ms. Ink for everyone
// (MESITA-6536, MESITA-6782): the word; the place
// as a card one step lighter, with one Switch place pill inside it (MESITA-6720); then the rows in two titled
// groups, Activity and Manage (Pato, 2026-12-13, MESITA-6846), the open page a soft grey pill; at the foot one
// Account row (MESITA-6720) wearing the account's photo or initials, where the switch to the guest app lives. A row, the scrim or
// Android's Back closes it; the page behind takes no touch.

export const MENU_WIDTH = 288;
const SLIDE_MS = 200;

/** `onPress` null: no place is chosen, so the row is greyed and inert.
 *  `badge` (MESITA-6729, Payments' "Complete") is a blue status box. */
export type MenuItem = {
  key: string;
  label: string;
  icon: IconName;
  active: boolean;
  dot?: string;
  badge?: string;
  /** Live bids now: a wine round count. */
  live?: number;
  /** The Account row's face: the photo, else the initials, in place of the icon. */
  face?: { photo: string | null; initials: string };
  onPress: (() => void) | null;
};

/** A group of rows under its small title; `label` null: no title. */
export type MenuSection = { key: string; label: string | null; rows: MenuItem[] };

export type MenuPlace = { name: string; role: string | null; photo: string | null; hasPlace: boolean; active: boolean; onPress: () => void };

type Props = {
  open: boolean;
  onClose: () => void;
  onWordmark: () => void;
  place: MenuPlace;
  sections: MenuSection[];
  account: MenuItem;
};

export function SideMenu({ open, onClose, onWordmark, place, sections, account }: Props) {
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
        <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={onClose} style={[StyleSheet.absoluteFill, styles.scrim]} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        accessibilityLabel="Menu"
        style={[
          styles.drawer,
          { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.md },
          { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-MENU_WIDTH, 0] }) }] },
        ]}
      >
        <Pressable accessibilityRole="link" accessibilityLabel="Mesita Beta" onPress={close(onWordmark)} style={styles.wordmark}>
          <Text role="wordmark" style={styles.onInk}>
            Mesita
          </Text>
          <BetaTag wordmarkSize={roles.wordmark.fontSize} color={colors.onInk} />
        </Pressable>
        <ScrollView style={styles.groups} contentContainerStyle={styles.groupsInner} showsVerticalScrollIndicator={false}>
          <View accessibilityRole="none" accessibilityLabel="Place" style={styles.placeCard}>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={place.hasPlace ? `${place.name}, switch place` : "Places"}
              accessibilityState={{ selected: place.active }}
              onPress={close(place.onPress)}
              style={({ pressed }) => [styles.placeHead, pressed && styles.pressed]}
            >
              <PlacePhoto photo={place.photo} size={52} />
              <View style={styles.placeText}>
                <Text role="strong" numberOfLines={2} style={styles.onInk}>
                  {place.name}
                </Text>
                <Text role="caption" numberOfLines={1} style={styles.onInkSoft}>
                  {place.role ?? "Places"}
                </Text>
              </View>
            </Pressable>
            <View style={styles.placePills}>
              <Pill icon="arrow-left-right" label="Switch place" active={place.active} onPress={close(place.onPress)} />
            </View>
          </View>
          {sections.map((section) => (
            <View key={section.key} style={styles.group} accessibilityRole="none" accessibilityLabel={section.label ?? undefined}>
              {section.label ? (
                <Text role="caption" accessibilityRole="header" style={[styles.onInkSoft, styles.groupLabel]}>
                  {section.label}
                </Text>
              ) : null}
              {section.rows.map((row) => (
                <Row key={row.key} row={row} onPress={row.onPress ? close(row.onPress) : null} />
              ))}
            </View>
          ))}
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

/** A pill inside the ink place card. */
function Pill({ icon, label, active = false, onPress }: { icon: IconName; label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.inkPill, pressed && styles.pressed]}
    >
      <Icon name={icon} size={18} color={colors.onInk} strokeWidth={2} />
      <Text role="label" numberOfLines={1} style={styles.onInk}>
        {label}
      </Text>
    </Pressable>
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
  const inner = (
    <>
      <View style={styles.iconSlot}>
        {row.face ? <Face face={row.face} /> : <Icon name={row.icon} size={20} color={colors.onInk} strokeWidth={row.active ? 2.5 : 1.75} />}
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
      {row.badge ? <StatusBox status={{ label: row.badge, tone: "blue" }} /> : null}
      {row.dot ? <View style={styles.dot} /> : null}
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={`${row.label}: choose a place first`} accessibilityState={{ disabled: true }} style={[styles.row, styles.off]}>
        {inner}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={row.dot ? `${row.label}: ${row.dot}` : row.badge ? `${row.label}: ${row.badge}` : row.live ? `${row.label}: ${row.live} live` : row.label}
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
  wordmark: { flexDirection: "row", alignItems: "center", height: 40, paddingHorizontal: space.md, marginBottom: 20, alignSelf: "flex-start" },
  groups: { flex: 1 },
  groupsInner: { gap: 2, paddingVertical: 2 },
  placeCard: { gap: space.md, padding: 14, borderRadius: radius["2xl"], backgroundColor: colors.menuCard },
  placeHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  placeText: { flex: 1, minWidth: 0, gap: 2 },
  placePills: { flexDirection: "row", gap: space.sm },
  inkPill: {
    flex: 1,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: space.md,
    borderRadius: radius.full,
    backgroundColor: colors.menuPill,
  },
  onInk: { color: colors.onInk },
  onInkSoft: { color: colors.onMenuSoft },
  group: { marginTop: 20, gap: 2 },
  groupLabel: { paddingHorizontal: 14, paddingBottom: 4, textTransform: "uppercase", letterSpacing: 1.7 },
  face: { width: 24, height: 24, borderRadius: 12, overflow: "hidden" },
  initials: { alignItems: "center", justifyContent: "center", backgroundColor: colors.menuPill },
  initialsText: { fontWeight: weight.bold },
  row: { height: 44, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: radius.xl },
  pill: { backgroundColor: colors.menuRow },
  live: { minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, borderRadius: radius.full, backgroundColor: colors.wine },
  liveCount: { fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  iconSlot: { width: 24, alignItems: "center" },
  flex: { flex: 1, minWidth: 0 },
  on: { fontWeight: weight.semibold },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.onMenuSoft },
  foot: { marginTop: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.menuLine },
});
