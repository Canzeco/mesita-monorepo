import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, countryColors, pressedStyle, radius, space } from "@/theme";

import { ALL_CITIES, type City } from "../cities";
import { type Point } from "../model";
import { LocationCard } from "./location-card";

type Cell = { city: City; tint: string };

/** The cities in colour blocks: one block per run of the same colour, in
 *  the list's order (Mexico, the United States, Canada, Europe, Asia). */
const BLOCKS: Cell[][] = ALL_CITIES.reduce<Cell[][]>((blocks, { city, country }) => {
  const tint = countryColors[country.id];
  const last = blocks.at(-1);
  if (last && last[0].tint === tint) last.push({ city, tint });
  else blocks.push([{ city, tint }]);
  return blocks;
}, []);

/** Kilometres between two points, near enough to pick the nearest city. */
function km(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/** The blocks with the guest's own first (MESITA-6940: "your country
 *  first"): the block holding the city nearest where Home looks from leads,
 *  the rest keep their order. No point: the list's order, Mexico first. */
export function orderedBlocks(from: Point | null): Cell[][] {
  if (!from) return BLOCKS;
  let lead = 0;
  let best = Infinity;
  BLOCKS.forEach((block, i) =>
    block.forEach(({ city }) => {
      const d = km(from, city);
      if (d < best) [best, lead] = [d, i];
    }),
  );
  return [BLOCKS[lead], ...BLOCKS.filter((_, i) => i !== lead)];
}

/** Rows of three, the last padded so its cells keep the same width. */
function rowsOf3(cells: Cell[]): (Cell | null)[][] {
  const rows: (Cell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 3) {
    const row: (Cell | null)[] = cells.slice(i, i + 3);
    while (row.length < 3) row.push(null);
    rows.push(row);
  }
  return rows;
}

/** THE CITIES CARD (MESITA-6940, Pato: "all cities must be quickly
 *  visible", "don't separate cities by countries, just cities", "keep
 *  different colors"): every city at once, three to a row, in colour blocks
 *  with no headings and no tabs. A city is a pre-saved circle (Pato: "cities
 *  are basically pre-saved circles"), so picking one ranks over its circle. */
export function CitiesList({ cityId, from, onPick }: { cityId: string | null; from: Point | null; onPick: (city: City) => void }) {
  const t = useT();
  return (
    <LocationCard title={t("home.location.cardCities")} lens={t("home.location.lensCity")}>
      <Text role="caption" tone="muted" style={styles.hint}>
        {t("home.location.cityHint")}
      </Text>
      <View style={styles.blocks}>
        {orderedBlocks(from).map((block) => (
          <View key={block[0].city.id} style={styles.block}>
            {rowsOf3(block).map((row) => (
              <View key={row[0]?.city.id} style={styles.row}>
                {row.map((cell, i) =>
                  cell ? (
                    <CityCell key={cell.city.id} cell={cell} chosen={cell.city.id === cityId} onPress={() => onPick(cell.city)} />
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

function CityCell({ cell, chosen, onPress }: { cell: Cell; chosen: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={cell.city.name}
      accessibilityState={{ selected: chosen }}
      onPress={onPress}
      style={({ pressed }) => [styles.cell, styles.city, chosen && styles.cityOn, pressed && pressedStyle]}
      testID={`city-${cell.city.id}`}
    >
      <View style={[styles.dot, { backgroundColor: cell.tint }, chosen && styles.dotOn]} />
      <Text role="label" tone={chosen ? "onInk" : "ink"} numberOfLines={2} style={styles.name}>
        {cell.city.name}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hint: { paddingHorizontal: space.xs },
  blocks: { gap: space.md },
  block: { gap: 6 },
  row: { flexDirection: "row", gap: 6 },
  cell: { flex: 1, minWidth: 0 },
  city: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.md,
    backgroundColor: colors.fill,
  },
  cityOn: { backgroundColor: colors.ink },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotOn: { borderWidth: 1.5, borderColor: colors.onInk },
  name: { flex: 1, minWidth: 0 },
});
