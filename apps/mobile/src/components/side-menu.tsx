import { useEffect, useState } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BetaTag } from "@/components/beta-tag";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { PlacePhoto } from "@/components/top-bar";
import { colors, radius, space, type as roles, weight } from "@/theme";

// THE BUSINESS SIDE MENU (the web's BusinessShell drawer, MESITA-6327):
// 288pt from the left over a 40% scrim, in 200ms. The word, then Place (the
// place card), Monitor and Manage; at the foot Account and Switch to Mesita.
// No colour (MESITA-3148): grey labels, monochrome icons, the open page a
// soft grey pill. Mesita staff get the dark menu (MESITA-3297). A row, the
// scrim or Android's Back closes it; the page behind takes no touch.

export const MENU_WIDTH = 288;
const SLIDE_MS = 200;

/** `onPress` null: no place is chosen, so the row is greyed and inert. */
export type MenuItem = { key: string; label: string; icon: IconName; active: boolean; dot?: string; onPress: (() => void) | null };

export type MenuPlace = { name: string; role: string | null; photo: string | null; hasPlace: boolean; active: boolean; onPress: () => void };

type Props = {
  open: boolean;
  onClose: () => void;
  staff: boolean;
  onWordmark: () => void;
  place: MenuPlace;
  add: MenuItem;
  groups: { label: string; rows: MenuItem[] }[];
  account: MenuItem;
  onSwitch: () => void;
};

export function SideMenu({ open, onClose, staff, onWordmark, place, add, groups, account, onSwitch }: Props) {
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
  const ink = staff ? colors.onInk : colors.ink;
  const tone = staff ? dark : light;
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
          tone.drawer,
          { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.md },
          { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-MENU_WIDTH, 0] }) }] },
        ]}
      >
        <Pressable accessibilityRole="link" accessibilityLabel="Mesita Beta" onPress={close(onWordmark)} style={styles.wordmark}>
          <Text role="wordmark" style={{ color: ink }}>
            Mesita
          </Text>
          <BetaTag wordmarkSize={roles.wordmark.fontSize} color={ink} />
        </Pressable>
        <ScrollView style={styles.groups} contentContainerStyle={styles.groupsInner} showsVerticalScrollIndicator={false}>
          <View accessibilityRole="none" accessibilityLabel="Place">
            <GroupLabel label="Place" staff={staff} />
            <View style={[styles.card, tone.card]}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={place.hasPlace ? `${place.name}, switch place` : "Places"}
                accessibilityState={{ selected: place.active }}
                onPress={close(place.onPress)}
                style={({ pressed }) => [styles.cardRow, styles.placeRow, (place.active || pressed) && tone.pill]}
              >
                <PlacePhoto photo={place.photo} />
                <View style={styles.cardText}>
                  <Text role="strong" numberOfLines={1} style={{ color: ink }}>
                    {place.name}
                  </Text>
                  <Text role="caption" numberOfLines={1} style={tone.muted}>
                    {place.role ?? "Places"}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={add.label}
                accessibilityState={{ selected: add.active }}
                onPress={close(add.onPress)}
                style={({ pressed }) => [styles.cardRow, styles.addRow, tone.rule, (add.active || pressed) && tone.pill]}
              >
                <View style={styles.addIcon}>
                  <Icon name="plus" size={18} color={ink} strokeWidth={add.active ? 2.5 : 2} />
                </View>
                <Text role="label" numberOfLines={1} style={[styles.flex, { color: ink }, add.active && styles.on]}>
                  {add.label}
                </Text>
              </Pressable>
            </View>
          </View>
          {groups.map((g) => (
            <View key={g.label} accessibilityLabel={g.label} style={styles.group}>
              <GroupLabel label={g.label} staff={staff} />
              {g.rows.map((row) => (
                <Row key={row.key} row={row} staff={staff} onPress={row.onPress ? close(row.onPress) : null} />
              ))}
            </View>
          ))}
        </ScrollView>
        <View style={[styles.foot, tone.rule]}>
          <Row row={account} staff={staff} onPress={close(account.onPress)} />
          <Pressable
            testID="switch-mesita"
            accessibilityRole="button"
            accessibilityLabel="Switch to Mesita"
            onPress={close(onSwitch)}
            style={({ pressed }) => [styles.row, tone.switch, pressed && tone.pill]}
          >
            <View style={styles.iconSlot}>
              <Icon name="arrow-left-right" size={20} color={ink} strokeWidth={2} />
            </View>
            <Text role="label" numberOfLines={1} style={[styles.flex, styles.on, { color: ink }]}>
              Switch to Mesita
            </Text>
          </Pressable>
        </View>
      </Animated.View>
    </Modal>
  );
}

function GroupLabel({ label, staff }: { label: string; staff: boolean }) {
  return (
    <View style={styles.groupLabel}>
      <Text role="caption" style={staff ? dark.muted : light.muted}>
        {label}
      </Text>
    </View>
  );
}

/** Every row one size (MESITA-3153): 40pt, a 20pt icon slot. The open page:
 *  the grey pill, the heavier icon and word. */
function Row({ row, staff, onPress }: { row: MenuItem; staff: boolean; onPress: (() => void) | null }) {
  const tone = staff ? dark : light;
  const ink = staff ? colors.onInk : colors.ink;
  const inner = (
    <>
      <View style={styles.iconSlot}>
        <Icon name={row.icon} size={20} color={ink} strokeWidth={row.active ? 2.5 : 1.75} />
      </View>
      <Text role="label" numberOfLines={1} style={[styles.flex, { color: ink }, row.active && styles.on]}>
        {row.label}
      </Text>
      {row.dot ? <View style={[styles.dot, tone.dot]} /> : null}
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
      accessibilityLabel={row.dot ? `${row.label}: ${row.dot}` : row.label}
      accessibilityState={{ selected: row.active }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, (row.active || pressed) && tone.pill]}
    >
      {inner}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: colors.menuScrim },
  drawer: { position: "absolute", top: 0, bottom: 0, left: 0, width: MENU_WIDTH, paddingHorizontal: space.md, borderRightWidth: 1 },
  wordmark: { flexDirection: "row", alignItems: "center", height: 40, paddingHorizontal: space.md, marginBottom: space.lg, alignSelf: "flex-start" },
  groups: { flex: 1 },
  groupsInner: { gap: 2, paddingVertical: 2 },
  group: { marginTop: space.lg + space.xs, gap: 2 },
  groupLabel: { height: 28, paddingHorizontal: space.md, justifyContent: "center" },
  card: { borderWidth: 1, borderRadius: radius.lg, overflow: "hidden" },
  cardRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: 10 },
  placeRow: { height: 48 },
  addRow: { height: 40, borderTopWidth: 1 },
  addIcon: { width: 28, alignItems: "center" },
  cardText: { flex: 1, minWidth: 0 },
  row: { height: 40, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, borderRadius: radius.lg },
  iconSlot: { width: 20, alignItems: "center" },
  flex: { flex: 1, minWidth: 0 },
  on: { fontWeight: weight.semibold },
  off: { opacity: 0.4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  foot: { marginTop: space.sm, paddingTop: space.sm, borderTopWidth: 1, gap: 6 },
});

const light = StyleSheet.create({
  drawer: { backgroundColor: colors.paper, borderRightColor: colors.border },
  card: { backgroundColor: colors.paper, borderColor: colors.border },
  rule: { borderTopColor: colors.border },
  pill: { backgroundColor: colors.fill },
  switch: { backgroundColor: colors.fill },
  muted: { color: colors.muted },
  dot: { backgroundColor: colors.muted },
});

/** Mesita staff's menu (MESITA-3297): the near-black, the same rows. */
const dark = StyleSheet.create({
  drawer: { backgroundColor: colors.ink, borderRightColor: colors.onInkLine },
  card: { backgroundColor: colors.ink, borderColor: colors.onInkLine },
  rule: { borderTopColor: colors.onInkLine },
  pill: { backgroundColor: colors.onPhotoFill },
  switch: { backgroundColor: colors.onPhotoFill },
  muted: { color: colors.onInkSoft },
  dot: { backgroundColor: colors.onInkSoft },
});
