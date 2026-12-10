import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, countryColors, pressedStyle, radius, space } from "@/theme";

import { CONTINENTS, type City } from "../cities";

/** THE CITIES LIST (MESITA-6569), the web's CitiesPanel drawn inline in the
 *  Location window: a hint, a tab per continent, then each country as a small
 *  caption with its colour dot over its cities in two columns. The chosen
 *  city is tinted. */
export function CitiesList({ cityId, onPick }: { cityId: string | null; onPick: (city: City) => void }) {
  const t = useT();
  const [continentId, setContinentId] = useState(
    () => CONTINENTS.find((k) => k.countries.some((n) => n.cities.some((c) => c.id === cityId)))?.id ?? CONTINENTS[0].id,
  );
  const continent = CONTINENTS.find((c) => c.id === continentId) ?? CONTINENTS[0];
  return (
    <View style={styles.root}>
      <Text role="caption" tone="muted" style={styles.hint}>
        {t("home.location.cityHint")}
      </Text>
      <View accessibilityRole="tablist" style={styles.tabs}>
        {CONTINENTS.map((c) => {
          const on = c.id === continent.id;
          return (
            <Pressable
              key={c.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setContinentId(c.id)}
              style={({ pressed }) => [styles.tab, on && styles.tabOn, pressed && pressedStyle]}
              testID={`continent-${c.id}`}
            >
              <Text role="label" tone={on ? "ink" : "muted"}>
                {t(c.labelKey)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {continent.countries.map((country) => {
        const tint = countryColors[country.id];
        return (
          <View key={country.id} style={styles.country}>
            <View style={styles.caption}>
              <View style={[styles.dot, { backgroundColor: tint }]} />
              <Text role="button" tone="muted" style={styles.upper}>
                {t(country.labelKey)}
              </Text>
            </View>
            <View style={styles.grid}>
              {country.cities.map((city) => {
                const chosen = city.id === cityId;
                return (
                  <Pressable
                    key={city.id}
                    accessibilityRole="button"
                    accessibilityLabel={city.name}
                    accessibilityState={{ selected: chosen }}
                    onPress={() => onPick(city)}
                    style={({ pressed }) => [styles.city, chosen && styles.cityOn, pressed && pressedStyle]}
                    testID={`city-${city.id}`}
                  >
                    <View style={[styles.disc, { backgroundColor: tint }]}>
                      <Icon name={city.icon} size={20} strokeWidth={1.7} color={colors.onInk} />
                    </View>
                    <Text role="label" numberOfLines={1} style={styles.name}>
                      {city.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xl, gap: space.md },
  hint: { paddingHorizontal: space.xs },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  tab: { height: 44, paddingHorizontal: 14, justifyContent: "center", borderRadius: radius.xl },
  tabOn: { backgroundColor: colors.fill },
  country: { gap: space.xs },
  caption: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.xs },
  dot: { width: 10, height: 10, borderRadius: 5 },
  upper: { textTransform: "uppercase", letterSpacing: 0.5 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: space.xs },
  city: {
    width: "50%",
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.sm,
    borderRadius: radius.xl,
  },
  cityOn: { backgroundColor: colors.fill },
  disc: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  name: { flex: 1, minWidth: 0 },
});
