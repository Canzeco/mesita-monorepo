import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { creditsHelp } from "@/generated/shared/lib/credits-help";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useLocale } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

/** HOW IT WORKS AT THE BOTTOM (MESITA-5302, the web's CreditsHowItWorks):
 *  in person only first, then the rules, one source (credits-help) in the
 *  guest's language. Closed until tapped. */
export function HowItWorks({ grey = false }: { /** On a white page: the grey panel. */ grey?: boolean }) {
  const pt = usePlaceT();
  const help = creditsHelp(useLocale());
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.panel, grey && styles.grey]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={styles.howHead}>
        <Icon name="info" size={18} />
        <Text role="strong" style={styles.flex}>{pt("creditsHowTitle")}</Text>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        <>
          <Text role="small" tone="muted">{pt("creditsHowLead")}</Text>
          <View style={[styles.inPerson, grey && styles.inPersonOnGrey]}>
            <Text role="label">{help.inPerson.title}</Text>
            <Text role="small">{help.inPerson.text}</Text>
          </View>
          {help.rules.map((rule, i) => (
            <View key={rule.title} style={styles.rule}>
              <View style={styles.ruleNumber}>
                <Text role="caption" tone="onInk">{i + 1}</Text>
              </View>
              <View style={styles.flex}>
                <Text role="label">{rule.title}</Text>
                <Text role="small" tone="muted">{rule.text}</Text>
              </View>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The system's SectionCard on the grey page: 22 corner, 20 in, no border.
  panel: { backgroundColor: colors.paper, borderRadius: radius.panel, padding: space.card, gap: space.sm },
  grey: { backgroundColor: colors.fill },
  howHead: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 },
  inPerson: { gap: space.xs, padding: space.md, backgroundColor: colors.fill, borderRadius: radius.xl },
  inPersonOnGrey: { backgroundColor: colors.paper },
  rule: { flexDirection: "row", gap: space.sm },
  ruleNumber: { width: 24, height: 24, borderRadius: radius.full, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
});
