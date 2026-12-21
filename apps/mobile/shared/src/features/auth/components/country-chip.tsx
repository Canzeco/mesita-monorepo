import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { DS } from "@/generated/design-system";
import { colors, pressedStyle, radius, space } from "@/theme";

import { COUNTRIES, countryOf, type CountryCode } from "../countries";

type Props = { code: CountryCode; onChange: (code: CountryCode) => void };

/** The dial code at the start of a phone field, "+52 ⌄", and the app's own
 *  list of countries it opens (MESITA-6326). No flags: iOS draws flag emoji
 *  in this app as "?" (as the Tags box, MESITA-6322). No hidden system
 *  picker under the chip: its label showed through. Sign and Me › Phone.
 *  The chip is the design system's Chip (MESITA-7509): a 36 pt capsule of
 *  `fill`, 15 pt semibold, sitting 8 pt inside the field's left end; the
 *  list's rows are the system's 44 pt rows (MESITA-7616). */
export function CountryChip({ code, onChange }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const country = countryOf(code);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("signIn.countryCode", { dial: country.dial, name: country.name })}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.chip, pressed && pressedStyle]}
        testID="country"
      >
        <Text role="rowStrong">{`+${country.dial}`}</Text>
        <Icon strokeWidth={2.25} name="chevron-down" size={16} color={colors.muted} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <Text role="title">{t("signIn.country")}</Text>
        <ScrollView style={styles.list} contentContainerStyle={styles.card}>
          {COUNTRIES.map(([value, name, dial]) => {
            const chosen = value === code;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                onPress={() => {
                  onChange(value);
                  setOpen(false);
                }}
                style={({ pressed }) => [styles.row, pressed && pressedStyle]}
                testID={`country-${value}`}
              >
                <Text role={chosen ? "strong" : "body"} style={styles.name}>
                  {name}
                </Text>
                <Text tone="muted">{`+${dial}`}</Text>
                <View style={styles.check}>
                  {chosen ? <Icon strokeWidth={2.5} name="check" size={18} color={colors.ink} /> : null}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
        <Button label={t("signIn.countryClose")} kind="secondary" onPress={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

/** The system Chip's height: a 44 pt row less 8. */
const CHIP_HEIGHT = DS.space.sizeRow - DS.space.sm;

const styles = StyleSheet.create({
  chip: {
    alignSelf: "center",
    height: CHIP_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    marginLeft: space.sm,
    paddingLeft: space.lg,
    paddingRight: space.md,
    borderRadius: radius.full,
    backgroundColor: colors.fill,
  },
  list: { flex: 1 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius["2xl"], paddingHorizontal: space.lg },
  row: {
    minHeight: DS.space.sizeRow,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  name: { flex: 1 },
  check: { width: 18, alignItems: "flex-end" },
});
