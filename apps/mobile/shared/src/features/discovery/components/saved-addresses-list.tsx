import { Alert, Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius } from "@/theme";

import {
  ADDRESS_KINDS,
  SAVED_ADDRESSES_MAX,
  useSavedAddresses,
  useWriteSavedAddress,
  type AddressKind,
  type SavedAddress,
} from "../saved-addresses";
import { LocationCard } from "./location-card";
import { SPLIT_POINT_BAR } from "../families";

export const ADDRESS_ICON: Record<AddressKind, IconName> = {
  home: "house",
  work: "briefcase",
  hotel: "bed-double",
  other: "map-pin",
};

export const ADDRESS_WORD: Record<AddressKind, string> = {
  home: "home.location.kind.home",
  work: "home.location.kind.work",
  hotel: "home.location.kind.hotel",
  other: "home.location.kind.other",
};

/** THE SAVED ADDRESSES CARD (MESITA-6914, a card since MESITA-6940): each of
 *  the guest's saved addresses as a row (its icon, its name, its address
 *  line), then "Save an address", which opens its own page. A saved address
 *  is a point, so the card's pill names the point's lenses. A long press
 *  renames or deletes one (decision: long press, not swipe; the page scrolls,
 *  so a swipe would fight it). */
export function SavedAddressesList({
  member,
  chosenId,
  onPick,
  onRenamed,
  onAdd,
}: {
  member: boolean;
  chosenId: string | null;
  onPick: (address: SavedAddress) => void;
  /** A rename landed: the chosen one's name follows it on Home. */
  onRenamed: (address: SavedAddress) => void;
  onAdd: () => void;
}) {
  const t = useT();
  const list = useSavedAddresses(member);
  const write = useWriteSavedAddress();
  if (!member) return null;
  const addresses = list.data ?? [];

  const manage = (a: SavedAddress) => {
    const fail = () => Alert.alert(t("home.location.saveFailed"));
    Alert.alert(t(ADDRESS_WORD[a.kind]), a.line, [
      ...ADDRESS_KINDS.filter((k) => k !== a.kind).map((k) => ({
        text: t("home.location.renameTo", { name: t(ADDRESS_WORD[k]) }),
        onPress: () =>
          write.mutate(
            { op: "rename", id: a.id, kind: k },
            {
              onError: fail,
              onSuccess: (list) => {
                const now = list.find((x) => x.id === a.id);
                if (now) onRenamed(now);
              },
            },
          ),
      })),
      {
        text: t("home.location.delete"),
        style: "destructive" as const,
        onPress: () => write.mutate({ op: "remove", id: a.id }, { onError: fail }),
      },
      { text: t("home.location.cancel"), style: "cancel" as const },
    ]);
  };

  return (
    <LocationCard title={t("home.location.saved")} lens={t(SPLIT_POINT_BAR ? "home.location.lensPoint" : "home.location.lensCity")}>
      {addresses.map((a) => {
        const chosen = a.id === chosenId;
        return (
          <Pressable
            key={a.id}
            accessibilityRole="button"
            accessibilityLabel={`${t(ADDRESS_WORD[a.kind])}. ${a.line}`}
            accessibilityHint={t("home.location.manageHint")}
            accessibilityState={{ selected: chosen }}
            onPress={() => onPick(a)}
            onLongPress={() => manage(a)}
            style={({ pressed }) => [styles.row, pressed && pressedStyle]}
            testID={`saved-${a.id}`}
          >
            <View style={[styles.disc, chosen && styles.discOn]}>
              <Icon strokeWidth={2.25} name={ADDRESS_ICON[a.kind]} size={16} color={chosen ? colors.onInk : colors.ink} />
            </View>
            <View style={styles.words}>
              <Text role="label">{t(ADDRESS_WORD[a.kind])}</Text>
              <Text role="caption" tone="muted" numberOfLines={1}>
                {a.line}
              </Text>
            </View>
            {chosen ? <Icon strokeWidth={2.25} name="check" size={16} /> : null}
          </Pressable>
        );
      })}
      {addresses.length < SAVED_ADDRESSES_MAX ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("home.location.saveAddress")}
          onPress={onAdd}
          style={({ pressed }) => [styles.row, styles.last, pressed && pressedStyle]}
          testID="save-an-address"
        >
          <View style={[styles.disc, styles.discAdd]}>
            <Icon strokeWidth={2.5} name="plus" size={16} color={colors.brand} />
          </View>
          <Text role="label" tone="brand" style={styles.words}>
            {t("home.location.saveAddress")}
          </Text>
        </Pressable>
      ) : null}
    </LocationCard>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  last: { borderBottomWidth: 0 },
  disc: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.fill },
  discOn: { backgroundColor: colors.ink },
  discAdd: { backgroundColor: "transparent", borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.brand },
  words: { flex: 1, gap: 2 },
});
