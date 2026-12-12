import { StyleSheet, TextInput, View } from "react-native";

import { useT } from "@/lib/i18n/useT";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import { MAX_PARTY } from "../party";
import { Box } from "./box";
import { Choice } from "./choice";

/** HOW MANY, one tap each in two rows of five, and the note for the place. */
export function PeoplePicker({ party, notes, maxNotes, onParty, onNotes }: {
  party: number;
  notes: string;
  maxNotes?: number;
  onParty: (party: number) => void;
  onNotes: (notes: string) => void;
}) {
  const t = useT();
  return (
    <>
      <Box title={t("bookings.reserve.howMany")}>
        <View style={styles.grid}>
          {Array.from({ length: MAX_PARTY }, (_, i) => i + 1).map((n) => (
            <View key={n} style={styles.cell}>
              <Choice role="heading" label={String(n)} spoken={t("bookings.reserve.party", { count: n })} on={party === n} onPress={() => onParty(n)} style={styles.tile} />
            </View>
          ))}
        </View>
      </Box>
      <Box title={t("bookings.reserve.anythingElse")}>
        <TextInput
          value={notes}
          onChangeText={onNotes}
          maxLength={maxNotes}
          multiline
          // Return closes the keyboard: the note is read out on a call.
          submitBehavior="blurAndSubmit"
          returnKeyType="done"
          accessibilityLabel={t("bookings.reserve.anythingElse")}
          placeholder={t("bookings.reserve.notesPlaceholder")}
          placeholderTextColor={colors.muted}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={styles.note}
        />
      </Box>
    </>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -space.xs, rowGap: space.sm },
  cell: { width: "20%", paddingHorizontal: space.xs },
  tile: { height: 58, borderRadius: radius.lg },
  note: { ...type.body, letterSpacing: 0, minHeight: 96, textAlignVertical: "top", padding: space.md, borderWidth: 1, borderColor: colors.ringRest, borderRadius: radius.lg, color: colors.ink },
});
