import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { COUNTRIES, type City, type Country, type CountryId } from "../cities";
import { type Point } from "../model";
import { Flag } from "./flag";
import { LocationCard } from "./location-card";

/** Kilometres between two points, near enough to pick the nearest city. */
function km(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/** The countries with the guest's own first (MESITA-6940: "your country
 *  first"): the country holding the city nearest where Home looks from
 *  leads, the rest keep their order. No point: the list's order, Mexico first. */
function orderedCountries(from: Point | null): Country[] {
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

type Cell = { city: City; country: CountryId };

/** Rows of two, the last padded so its cell keeps the same width. */
function rowsOf2(cells: Cell[]): (Cell | null)[][] {
  const rows: (Cell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 2) rows.push([cells[i], cells[i + 1] ?? null]);
  return rows;
}

/** THE CITIES CARD: every city at once, two to a row, each wearing its
 *  country's flag. No country heading (Pato, MESITA-7137: the flag already
 *  says it); the guest's own country's cities still come first. A city is a
 *  pre-saved circle (Pato: "cities are basically pre-saved circles"), so
 *  picking one ranks over its circle. */
export function CitiesList({ cityId, from, onPick }: { cityId: string | null; from: Point | null; onPick: (city: City) => void }) {
  const t = useT();
  const cells = orderedCountries(from).flatMap((country) => country.cities.map((city) => ({ city, country: country.id })));
  return (
    <LocationCard title={t("home.location.cardCities")} lens={t("home.location.lensCity")}>
      <Text role="caption" tone="muted" style={styles.hint}>
        {t("home.location.cityHint")}
      </Text>
      <View style={styles.grid}>
        {rowsOf2(cells).map((row) => (
          <View key={row[0]?.city.id} style={styles.row}>
            {row.map((cell) =>
              cell ? (
                <CityCell key={cell.city.id} city={cell.city} country={cell.country} chosen={cell.city.id === cityId} onPress={() => onPick(cell.city)} />
              ) : (
                <View key="gap" style={styles.cell} />
              ),
            )}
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
  grid: { gap: space.sm },
  row: { flexDirection: "row", gap: space.sm },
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
