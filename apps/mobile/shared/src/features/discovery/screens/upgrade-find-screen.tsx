import * as Crypto from "expo-crypto";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { Button } from "@/components/button";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useGate } from "@/features/auth";
import { openPlaceUpgrade, refusedKey } from "@/features/place";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, maxFontSizeMultiplier, pressedStyle, radius, space } from "@/theme";

import { useActiveLocation } from "../location-context";
import { usePlaceSearch } from "../queries";

/** UPGRADE YOUR PLACE (MESITA-6469, pricing plan step 7): Home's black card
 *  opens this. The guest finds their place on Mesita and the press goes
 *  through its claim (openPlaceUpgrade): claim first, then the tier, on one
 *  flow. A place not on Mesita yet is added first. */
export function UpgradeFindScreen({ onAdd }: { onAdd: (term: string) => void }) {
  const t = useT();
  const member = useGate().member;
  const here = useActiveLocation().location;
  const [term, setTerm] = useState("");
  const [token] = useState(() => Crypto.randomUUID());
  const search = usePlaceSearch(term, token, member, here ? { lat: here.lat, lng: here.lng } : null);
  const [opening, setOpening] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ id: string; line: string } | null>(null);

  const typed = term.trim().length >= 2;
  const rows = typed ? (search.data ?? []).filter((r) => r.mesitaId) : [];
  const searching = typed && (search.waiting || search.isFetching);
  const empty = typed && !searching && search.isSuccess && rows.length === 0;

  const open = async (id: string) => {
    if (opening) return;
    setOpening(id);
    setRefused(null);
    try {
      await openPlaceUpgrade(id);
    } catch (err) {
      const key = err instanceof EdgeError ? refusedKey(err.code) : "upgrade.refused.other";
      setRefused({ id, line: key === "upgrade.refused.other" ? t("home.upgradeFind.openFailed") : t(key) });
    } finally {
      setOpening(null);
    }
  };

  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.body} testID="upgrade-find">
      <View style={styles.words}>
        <Text role="heading">{t("home.upgradeFind.title")}</Text>
        <Text role="small" tone="muted">
          {t("home.upgradeFind.line")}
        </Text>
      </View>
      <TextInput
        value={term}
        onChangeText={(v) => {
          setTerm(v);
          setRefused(null);
        }}
        placeholder={t("home.upgradeFind.placeholder")}
        placeholderTextColor={colors.muted}
        accessibilityLabel={t("home.upgradeFind.placeholder")}
        returnKeyType="search"
        autoFocus
        autoCorrect={false}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={styles.input}
      />
      {searching && rows.length === 0 ? <Spinner /> : null}
      {search.isError && typed ? (
        <Text role="small" tone="danger">
          {t("home.upgradeFind.failed")}
        </Text>
      ) : null}
      {rows.length > 0 ? (
        <View style={styles.card}>
          {rows.map((r, i) => {
            const id = r.mesitaId!;
            return (
              <View key={id} style={i > 0 && styles.divider}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={r.mainText}
                  disabled={opening !== null}
                  onPress={() => void open(id)}
                  style={({ pressed }) => [styles.row, pressed && pressedStyle]}
                  testID="upgrade-find-row"
                >
                  <View style={styles.flex}>
                    <Text role="label" numberOfLines={1}>
                      {r.mainText}
                    </Text>
                    {r.secondaryText ? (
                      <Text role="small" tone="muted" numberOfLines={1}>
                        {r.secondaryText}
                      </Text>
                    ) : null}
                  </View>
                  {opening === id ? <Spinner /> : null}
                </Pressable>
                {refused?.id === id ? (
                  <Text role="small" tone="danger" style={styles.refused} accessibilityRole="alert">
                    {refused.line}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {empty ? (
        <View style={styles.words}>
          <Text role="small" tone="muted">
            {t("home.upgradeFind.none")}
          </Text>
          <Button label={t("home.addPlace.cta")} icon="plus" kind="secondary" onPress={() => onAdd(term.trim())} />
        </View>
      ) : null}
    </FormScroll>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, gap: space.lg },
  words: { gap: space.sm },
  input: {
    height: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    color: colors.ink,
  },
  card: { borderRadius: radius["2xl"], backgroundColor: colors.paper, paddingHorizontal: space.lg },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  flex: { flex: 1, minWidth: 0 },
  refused: { paddingBottom: space.md },
});
