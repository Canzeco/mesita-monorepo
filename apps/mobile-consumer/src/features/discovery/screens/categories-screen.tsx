import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { Window } from "@/components/window";
import { useSession } from "@/features/auth";
import { openWebAdd, useAddOnWeb, WEB_ADD_LABEL } from "@/features/place";
import { colors, radius, text, weight } from "@/theme";

import { FamilyChip } from "../components/family-chip";
import { chipsFor, homeChips, isSpecial, type Chip, type ChipKey } from "../families";
import { useActiveLocation } from "../location-context";
import type { Point } from "../model";

/** Every family, five across, under the special lists: Saved, an upright
 *  line, then the specials (the web's CategoriesModal). */
export function CategoriesScreen({
  onClose,
  onAdd,
  home = true,
}: {
  onClose: () => void;
  /** Add a place, leaning to the active location (the web's /search/add?lat&lng). */
  onAdd: (at: Point | null) => void;
  home?: boolean;
}) {
  const context = useActiveLocation();
  const member = useSession().guestId !== null;
  // Home's window writes Home's chip; Search's writes the map's own.
  const chip = home ? context.chip : context.mapChip;
  const selectChip = home ? context.selectChip : context.selectMapChip;
  // Home's window: Saved | All, then the families; Nearby, Popular and
  // Social live in Home's top bar (MESITA-5176). Search's: All, then the
  // families (MESITA-5199).
  const chips = home ? homeChips(member) : chipsFor();
  const saved = chips.filter((c) => c.key === "saved");
  const families = chips.filter((c) => !isSpecial(c.key));
  // Rows of five equal columns, 2 apart: the web's grid-cols-5 gap-x-0.5.
  const rows = Array.from({ length: Math.ceil(families.length / 5) }, (_, i) => families.slice(i * 5, i * 5 + 5));
  // Adding a new place is paid: it opens mesita.ai, never an in-app payment (MESITA-5180).
  const addOnWeb = useAddOnWeb();
  const add = () => {
    const at = context.location ? { lat: context.location.lat, lng: context.location.lng } : null;
    if (addOnWeb) {
      openWebAdd(at);
      return;
    }
    onClose();
    onAdd(at);
  };
  const pick = (key: ChipKey) => {
    selectChip(key);
    onClose();
  };
  const draw = (c: Chip) => (
    <FamilyChip key={c.key} chip={c} on={c.key === chip} wide={isSpecial(c.key) ? "special" : "grid"} onPress={() => pick(c.key)} />
  );
  return (
    <Window title="Categories" label="Categories" onClose={onClose}>
      <ScrollView>
        <View style={styles.specials}>
          {/* Two groups, a line after Saved when it is there (MESITA-5131):
              Saved | All on Home, Nearby Popular on Search. */}
          {saved.map(draw)}
          {saved.length > 0 ? <View style={styles.upright} /> : null}
          {chips.filter((c) => isSpecial(c.key) && c.key !== "saved").map(draw)}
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
        {/* Add a place at the foot (MESITA-5240): the web's slim black row,
            after the last family, inside the scroll. */}
        <Pressable
          accessibilityRole={addOnWeb ? "link" : "button"}
          accessibilityLabel={addOnWeb ? WEB_ADD_LABEL : "Add a place to Mesita"}
          onPress={add}
          style={styles.add}
          testID="categories-add"
        >
          {({ pressed }) => (
            <>
              <Text style={styles.addLine} numberOfLines={1}>
                Not on Mesita yet?
              </Text>
              <View style={[styles.addCta, pressed && styles.pressed]}>
                <Icon strokeWidth={2} name="zap" size={16} color={colors.ink} fill />
                <Text role="label">{addOnWeb ? WEB_ADD_LABEL : "Add a place"}</Text>
              </View>
            </>
          )}
        </Pressable>
      </ScrollView>
    </Window>
  );
}

const styles = StyleSheet.create({
  specials: { flexDirection: "row", justifyContent: "center", paddingHorizontal: 6, paddingTop: 12 },
  upright: { width: 1, marginHorizontal: 6, marginVertical: 4, backgroundColor: colors.border },
  rule: { height: 1, marginTop: 12, marginHorizontal: 20, backgroundColor: colors.border },
  grid: { rowGap: 12, paddingHorizontal: 6, paddingTop: 12, paddingBottom: 16 },
  gridRow: { flexDirection: "row", columnGap: 2 },
  cell: { flex: 1 },
  // The web's mx-5 mb-4 h-14 rounded-2xl bg-foreground pl-5 pr-2.5.
  add: {
    marginHorizontal: 20,
    marginBottom: 16,
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingLeft: 20,
    paddingRight: 10,
    borderRadius: radius["2xl"],
    backgroundColor: colors.ink,
  },
  addLine: { ...text.sm, flexShrink: 1, fontWeight: weight.semibold, color: colors.paper },
  addCta: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    backgroundColor: colors.paper,
  },
  pressed: { transform: [{ scale: 0.96 }] },
});
