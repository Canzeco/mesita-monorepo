import * as Crypto from "expo-crypto";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";

import { type Point } from "../model";
import {
  ADDRESS_KINDS,
  useAddressSearch,
  useResolveAddress,
  useWriteSavedAddress,
  type AddressHit,
  type AddressKind,
  type SavedAddress,
} from "../saved-addresses";
import { ADDRESS_ICON, ADDRESS_WORD } from "./saved-addresses-list";

/** SAVE AN ADDRESS (MESITA-6914), the Location window's second step: a
 *  search for street addresses only (no places, no cities), its results,
 *  then "Name it" (Home · Work · Hotel · Other) and Save and use it. One
 *  billing session: the keystrokes and the pick's point are one Google
 *  session. */
export function SaveAddress({
  origin,
  onBack,
  onSaved,
}: {
  origin: Point;
  onBack: () => void;
  onSaved: (address: SavedAddress) => void;
}) {
  const t = useT();
  const [token] = useState(() => Crypto.randomUUID());
  const [input, setInput] = useState("");
  const [hit, setHit] = useState<AddressHit | null>(null);
  const [kind, setKind] = useState<AddressKind>("home");
  const [error, setError] = useState<string | null>(null);
  const search = useAddressSearch(input, token, origin);
  const resolve = useResolveAddress(token);
  const write = useWriteSavedAddress();
  const busy = resolve.isPending || write.isPending;
  const rows = input.trim().length >= 3 ? (search.data ?? []) : [];

  const save = async () => {
    if (!hit) return;
    setError(null);
    try {
      const point = await resolve.mutateAsync(hit.placeId);
      const line = [hit.mainText, hit.secondaryText].filter(Boolean).join(", ");
      const list = await write.mutateAsync({ op: "add", kind, line, lat: point.lat, lng: point.lng });
      const saved = list.findLast((a) => a.line === line && a.kind === kind) ?? list.at(-1);
      if (saved) onSaved(saved);
    } catch (err) {
      setError(t(err instanceof EdgeError && err.code === "full" ? "home.location.savedFull" : "home.location.saveFailed"));
    }
  };

  return (
    <View style={styles.root}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("home.location.back")}
        onPress={onBack}
        style={({ pressed }) => [styles.back, pressed && pressedStyle]}
        testID="save-address-back"
      >
        <Icon name="chevron-left" size={20} strokeWidth={2.25} />
        <Text role="label">{t("home.location.saveAddress")}</Text>
      </Pressable>
      <View style={styles.search}>
        <Icon name="search" size={18} strokeWidth={2.25} />
        <TextInput
          accessibilityLabel={t("home.location.addressLabel")}
          placeholder={t("home.location.addressPlaceholder")}
          placeholderTextColor={colors.muted}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          autoFocus
          autoCorrect={false}
          value={input}
          onChangeText={(next) => {
            setInput(next);
            setHit(null);
          }}
          style={styles.input}
          testID="address-input"
        />
        {search.isFetching || search.waiting ? <Spinner /> : null}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.results}>
        {rows.map((row) => {
          const on = hit?.placeId === row.placeId;
          return (
            <Pressable
              key={row.placeId}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={[row.mainText, row.secondaryText].filter(Boolean).join(", ")}
              onPress={() => setHit(row)}
              style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && pressedStyle]}
            >
              <Icon name="map-pin" size={18} color={colors.muted} />
              <View style={styles.words}>
                <Text role="label" numberOfLines={1}>
                  {row.mainText}
                </Text>
                {row.secondaryText ? (
                  <Text role="caption" tone="muted" numberOfLines={1}>
                    {row.secondaryText}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
        {search.isError ? (
          <Text role="caption" tone="danger" style={styles.note}>
            {t("home.location.searchFailed")}
          </Text>
        ) : null}
        <Text role="caption" tone="muted" style={styles.note}>
          {t("home.location.addressHint")}
        </Text>
      </ScrollView>
      {hit ? (
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Text role="strong">{t("home.location.nameIt")}</Text>
            <Text role="caption" tone="muted" numberOfLines={2}>
              {[hit.mainText, hit.secondaryText].filter(Boolean).join(", ")}
            </Text>
          </View>
          <View style={styles.kinds}>
            {ADDRESS_KINDS.map((k) => {
              const on = k === kind;
              return (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => setKind(k)}
                  style={({ pressed }) => [styles.kind, on && styles.kindOn, pressed && pressedStyle]}
                  testID={`kind-${k}`}
                >
                  <Icon name={ADDRESS_ICON[k]} size={16} strokeWidth={2.25} color={on ? colors.onInk : colors.ink} />
                  <Text role="label" tone={on ? "onInk" : "ink"}>
                    {t(ADDRESS_WORD[k])}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {error ? (
            <Text role="caption" tone="danger" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <Button label={t("home.location.saveAndUse")} pill busy={busy} onPress={() => void save()} testID="save-address" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexShrink: 1 },
  back: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.md },
  search: {
    marginHorizontal: space.lg,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
  input: { ...type.body, flex: 1, minWidth: 0, color: colors.ink, letterSpacing: 0 },
  results: { marginTop: space.sm },
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  rowOn: { backgroundColor: colors.fill },
  words: { flex: 1, minWidth: 0 },
  note: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  sheet: {
    gap: space.md,
    padding: space.lg,
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  sheetHead: { gap: 2 },
  kinds: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  kind: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: space.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kindOn: { backgroundColor: colors.ink, borderColor: colors.ink },
});
