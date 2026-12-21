import { ScrollView, StyleSheet, View } from "react-native";

import { Window } from "@/components/window";
import { colors, space } from "@/theme";

import { FamilyChip } from "../components/family-chip";
import { chipsFor, homeChips, isSpecial, type Chip, type ChipKey } from "../families";
import { useActiveLocation } from "../location-context";
import { useT } from "@/lib/i18n/useT";

/** Every family, five across, under the specials (the web's
 *  CategoriesModal). No Saved here (MESITA-5463): it is Me › Saved. */
export function CategoriesScreen({
  onClose,
  home = true,
}: {
  onClose: () => void;
  home?: boolean;
}) {
  const t = useT();
  const context = useActiveLocation();
  // Home's window writes Home's chip; Search's writes the map's own.
  const chip = home ? context.chip : context.mapChip;
  const selectChip = home ? context.selectChip : context.selectMapChip;
  // Home's window: All, then the families; Nearby, Popular and
  // Social live in Home's top bar (MESITA-5176). Search's: All, then the
  // families (MESITA-5199).
  const chips = home ? homeChips() : chipsFor();
  const families = chips.filter((c) => !isSpecial(c.key));
  // Rows of five equal columns, 2 apart: the web's grid-cols-5 gap-x-0.5.
  const rows = Array.from({ length: Math.ceil(families.length / 5) }, (_, i) => families.slice(i * 5, i * 5 + 5));
  const pick = (key: ChipKey) => {
    selectChip(key);
    onClose();
  };
  const draw = (c: Chip) => (
    <FamilyChip key={c.key} chip={c} on={c.key === chip} wide={isSpecial(c.key) ? "special" : "grid"} onPress={() => pick(c.key)} />
  );
  return (
    <Window title={t("home.label.categories")} label={t("home.label.categories")} onClose={onClose}>
      <ScrollView>
        <View style={styles.specials}>
          {/* All, on Home and on Search alike; Saved left the window
              (Pato, 2026-12-02, MESITA-5463). */}
          {chips.filter((c) => isSpecial(c.key)).map(draw)}
        </View>
        <View style={styles.rule} />
        <View style={styles.grid}>
          {rows.map((row, i) => (
            <View key={i} style={styles.gridRow}>
              {row.map(draw)}
              {Array.from({ length: 5 - row.length }, (_, j) => (
                <View key={`pad${j}`} style={styles.cell} />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </Window>
  );
}

const styles = StyleSheet.create({
  specials: { flexDirection: "row", justifyContent: "center", paddingHorizontal: space.sm, paddingTop: 12 },
  rule: { height: 1, marginTop: 12, marginHorizontal: 20, backgroundColor: colors.border },
  grid: { rowGap: 12, paddingHorizontal: space.sm, paddingTop: 12, paddingBottom: 16 },
  gridRow: { flexDirection: "row", columnGap: 2 },
  cell: { flex: 1 },
});
