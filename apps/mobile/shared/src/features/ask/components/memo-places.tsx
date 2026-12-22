import { Image } from "expo-image";
import { useRef, type ComponentRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { openFactOf, type Facts } from "@/features/discovery";
import { useCapabilities } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";
import { useSeenCard } from "@/lib/seen-places";
import { buttonHeight, colors, pressedStyle, radius, space, text, weight } from "@/theme";

import type { AskPlace } from "../api";

// MEMO'S PLACES (MESITA-7184), the web's MemoPanel.tsx: an answer leads with
// one large photo card; the rest are rows of one card.

/** Open in green or Closed in red, then the hour; nothing when unknown. */
export function OpenLine({ open }: { open: Facts["open"] }) {
  const t = useT();
  if (!open) return null;
  return (
    <Text role="small" numberOfLines={1}>
      <Text role="label" style={{ color: open.now ? colors.price : colors.closed }}>{open.now ? t("app.label.open") : t("memo.label.closed")}</Text>
      {open.when ? ` · ${open.when}` : ""}
    </Text>
  );
}

const openOf = (p: AskPlace) => openFactOf({ hours: p.hours, timezone: p.timezone ?? null });

export function BigPlace({ place, onOpen, onReserve }: { place: AskPlace; onOpen: () => void; onReserve: () => void }) {
  const t = useT();
  // MESITA-7700: no Reserve while Reservations is off.
  const reservationsOn = useCapabilities().reservations;
  const line = [place.kind, place.address].filter(Boolean).join(" · ");
  const card = useRef<ComponentRef<typeof View>>(null);
  useSeenCard(card, place.id, "memo");
  return (
    <View ref={card} collapsable={false} style={styles.card} testID="ask-place">
      {place.photo ? (
        <Pressable accessible={false} onPress={onOpen}>
          <Image source={place.photo} style={styles.photo} contentFit="cover" accessible={false} />
        </Pressable>
      ) : null}
      <View style={styles.body}>
        <View>
          <Text style={styles.name} accessibilityRole="header">{place.name}</Text>
          {line ? <Text role="small" tone="muted">{line}</Text> : null}
          <OpenLine open={openOf(place)} />
        </View>
        <View style={styles.buttons}>
          <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.button, styles.see, pressed && pressedStyle]}>
            <Text role="heading">{t("search.ask.seePlace")}</Text>
          </Pressable>
          {place.takes_reservations === false || !reservationsOn ? null : (
            <Pressable accessibilityRole="button" accessibilityLabel={t("place.spoken.reserveAt", { place: place.name })} onPress={onReserve} style={({ pressed }) => [styles.button, styles.reserve, pressed && pressedStyle]}>
              <Icon name="calendar-check" size={18} strokeWidth={2.25} color={colors.onButtonMain} />
              <Text role="heading" tone="onButtonMain">{t("app.label.reserve")}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

export function PlaceRows({ places, onOpen }: { places: readonly AskPlace[]; onOpen: (id: string) => void }) {
  return (
    <View style={styles.card}>
      {places.map((p, i) => <PlaceRow key={p.id} place={p} line={i > 0} onOpen={() => onOpen(p.id)} />)}
    </View>
  );
}

function PlaceRow({ place: p, line, onOpen }: { place: AskPlace; line: boolean; onOpen: () => void }) {
  const row = useRef<ComponentRef<typeof View>>(null);
  useSeenCard(row, p.id, "memo");
  return (
    <Pressable ref={row} accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.row, line && styles.line, pressed && pressedStyle]}>
      <Image source={p.photo} style={styles.thumb} contentFit="cover" accessible={false} />
      <View style={styles.words}>
        <Text role="rowStrong" numberOfLines={1}>{p.name}</Text>
        {p.kind || p.address ? <Text role="small" tone="muted" numberOfLines={1}>{p.kind || p.address}</Text> : null}
        <OpenLine open={openOf(p)} />
      </View>
      <Icon name="chevron-right" size={18} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  photo: { width: "100%", height: 252, backgroundColor: colors.bone },
  body: { gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.lg },
  name: { ...text.lg, fontWeight: weight.bold },
  buttons: { flexDirection: "row", gap: space.sm },
  // The system's Button: a 50pt capsule with a 17pt semibold word; See place grey, Reserve the pink main with dark words.
  button: { flex: 1, minHeight: buttonHeight.main, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.full },
  see: { backgroundColor: colors.fill },
  reserve: { backgroundColor: colors.buttonMain },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, paddingLeft: space.md, paddingRight: space.lg },
  line: { borderTopWidth: 1, borderColor: colors.hairline },
  thumb: { width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.bone },
  words: { flex: 1, minWidth: 0 },
});
