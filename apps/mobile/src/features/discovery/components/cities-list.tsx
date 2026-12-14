import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { CONTINENTS, type City, type Country, type CountryId } from "../cities";
import { type Point } from "../model";
import { Flag } from "./flag";
import { LocationCard } from "./location-card";

/** Every country in the list's order (Mexico, the United States, Canada,
 *  Europe, Asia). */
const COUNTRIES: Country[] = CONTINENTS.flatMap((k) => k.countries);

/** Kilometres between two points, near enough to pick the nearest city. */
function km(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/** The countries with the guest's own first (MESITA-6940: "your country
 *  first"): the country holding the city nearest where Home looks from
 *  leads, the rest keep their order. No point: the list's order, Mexico first. */
export function orderedCountries(from: Point | null): Country[] {
  if (!from) return COUNTRIES;
  let lead = 0;
  let best = Infinity;
  COUNTRIES.forEach((country, i) =>
    country.cities.forEach((city) => {
      const d = km(from, city);
      if (d < best) [best, lead] = [d, i];
    }),
  );
  return [COUNTRIES[lead], ...COUNTRIES.filter((_, i) => i !== lead)];
}

/** Rows of two (three until MESITA-6972: a flag and "San Francisco" need
 *  the width), the last padded so its cells keep the same width. */
function rowsOf2(cities: City[]): (City | null)[][] {
  const rows: (City | null)[][] = [];
  for (let i = 0; i < cities.length; i += 2) {
    const row: (City | null)[] = cities.slice(i, i + 2);
    while (row.length < 2) row.push(null);
    rows.push(row);
  }
  return rows;
}

/** THE CITIES CARD (MESITA-6940, MESITA-6959): every city at once, under
 *  its country (Pato, 2026-12-14: the flag in a small circle, the country's
 *  name and how many cities), two to a row, each city wearing its country's
 *  flag like the guest web's chips (MESITA-6972). A city is a
 *  pre-saved circle (Pato: "cities are basically pre-saved circles"), so
 *  picking one ranks over its circle. */
export function CitiesList({ cityId, from, onPick }: { cityId: string | null; from: Point | null; onPick: (city: City) => void }) {
  const t = useT();
  return (
    <LocationCard title={t("home.location.cardCities")} lens={t("home.location.lensCity")}>
      <Text role="caption" tone="muted" style={styles.hint}>
        {t("home.location.cityHint")}
      </Text>
      <View style={styles.blocks}>
        {orderedCountries(from).map((country) => (
          <View key={country.id} style={styles.block}>
            <View style={styles.head} accessibilityRole="header">
              <Flag country={country.id} size={26} />
              <Text role="label" numberOfLines={1} style={styles.country}>
                {t(country.labelKey)}
              </Text>
              <Text role="caption" tone="muted">
                {country.cities.length}
              </Text>
            </View>
            {rowsOf2(country.cities).map((row) => (
              <View key={row[0]?.id} style={styles.row}>
                {row.map((city, i) =>
                  city ? (
                    <CityCell key={city.id} city={city} country={country.id} chosen={city.id === cityId} onPress={() => onPick(city)} />
                  ) : (
                    <View key={`gap-${i}`} style={styles.cell} />
                  ),
                )}
              </View>
            ))}
          </View>
        ))}
      </View>
    </LocationCard>
  );
}

function CityCell({ city, country, chosen, onPress }: { city: City; country: CountryId; chosen: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={city.name}
      accessibilityState={{ selected: chosen }}
      onPress={onPress}
      style={({ pressed }) => [styles.cell, styles.city, chosen && styles.cityOn, pressed && pressedStyle]}
      testID={`city-${city.id}`}
    >
      <Flag country={country} />
      <Text role="label" tone={chosen ? "onInk" : "ink"} numberOfLines={1} style={styles.name}>
        {city.name}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hint: { paddingHorizontal: space.xs },
  blocks: { gap: space.md },
  block: { gap: 6 },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.xs, paddingBottom: 2 },
  country: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", gap: 6 },
  cell: { flex: 1, minWidth: 0 },
  city: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.md,
    backgroundColor: colors.fill,
  },
  cityOn: { backgroundColor: colors.ink },
  name: { flex: 1, minWidth: 0 },
});
