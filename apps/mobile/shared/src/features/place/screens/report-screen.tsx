import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { FormScroll } from "@/components/form-scroll";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { TextArea } from "@/components/text-area";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { PLACE_REPORT_NOTE_MAX, reportPlace, type PlaceProblem } from "../api";

const PROBLEMS: { key: PlaceProblem; label: string }[] = [
  { key: "closed", label: "place.report.closed" },
  { key: "wrong_info", label: "place.report.wrongInfo" },
  { key: "wrong_photos", label: "place.report.wrongPhotos" },
  { key: "other", label: "place.report.other" },
];

/** REPORT A PLACE (Pato, MESITA-7392: "just report, and then you say what and
 *  notes"): one choice, a note, Send. Only Something else needs the note. */
export function ReportPlaceScreen({ placeId, onDone }: { placeId: string; onDone: () => void }) {
  const t = useT();
  const [problem, setProblem] = useState<PlaceProblem | null>(null);
  const [note, setNote] = useState("");
  const send = useMutation({ mutationFn: (what: PlaceProblem) => reportPlace(placeId, what, note) });
  const failure = useErrorCopy(send.error);
  if (send.isSuccess) {
    return (
      <View style={[styles.page, styles.sent]} accessibilityLiveRegion="polite">
        <Icon name="check" size={40} strokeWidth={2.5} color={colors.placeGreen} />
        <Text role="title" style={styles.center}>{t("place.report.thanks")}</Text>
        <Button label={t("pay.bill.done")} pill onPress={onDone} />
      </View>
    );
  }
  const ready = problem !== null && (problem !== "other" || note.trim().length > 0);
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.content} keyboardDismissMode="on-drag">
      <Text role="title" accessibilityRole="header">{t("place.report.ask")}</Text>
      <View style={styles.card} accessibilityRole="radiogroup">
        {PROBLEMS.map((row, i) => {
          const on = problem === row.key;
          return (
            <Pressable
              key={row.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: send.isPending }}
              disabled={send.isPending}
              onPress={() => setProblem(row.key)}
              style={({ pressed }) => [styles.row, i > 0 && styles.line, pressed && pressedStyle]}
              testID={`report-${row.key}`}
            >
              <Text role="body" style={styles.grow}>{t(row.label)}</Text>
              <View style={[styles.radio, on && styles.radioOn]}>
                {on ? <Icon name="check" size={14} strokeWidth={3} color={colors.onInk} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <TextArea
        bare
        label={t("place.report.note")}
        value={note}
        onChange={setNote}
        max={PLACE_REPORT_NOTE_MAX}
        rows={4}
        placeholder={t(problem === "other" ? "place.report.noteOther" : "place.report.note")}
        disabled={send.isPending}
      />
      {send.isError ? (
        <Text role="small" tone="danger" accessibilityLiveRegion="polite">
          {failure.offline ? t("pay.checkConnection") : failure.message}
        </Text>
      ) : null}
      <Button label={t("place.report.send")} pill busy={send.isPending} disabled={!ready} onPress={() => problem && send.mutate(problem)} testID="send-place-report" />
      <Text role="small" tone="muted" style={styles.center}>{t("place.report.checked")}</Text>
    </FormScroll>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.lg },
  sent: { alignItems: "center", justifyContent: "center", gap: space.lg, padding: space.xl },
  center: { textAlign: "center" },
  grow: { flex: 1 },
  card: { borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg },
  line: { borderTopWidth: 1, borderTopColor: colors.border },
  radio: { width: 24, height: 24, borderRadius: radius.full, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  radioOn: { backgroundColor: colors.ink, borderColor: colors.ink },
});
