import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { colors, maxFontSizeMultiplier, space, type } from "@/theme";

import { REPORT_REASONS, reportPerson, type ReportReason } from "../api";
import { useT } from "@/lib/i18n/useT";

/** The server's cap on a report note (consumer-person-report). */
const NOTE_MAX = 500;

export function ReportPersonScreen({
  event,
  onSent,
}: {
  event: { placeId: string; kind: string; at: string };
  onSent: () => void;
}) {
  const t = useT();
  const [reason, setReason] = useState<ReportReason>("harassment");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const send = async () => {
    if (busy) return;
    setError(null);
    if (reason === "other" && note.trim().length === 0) {
      setError("home.social.reportNeedNote");
      return;
    }
    setBusy(true);
    try {
      await reportPerson(event, reason, note);
      setSent(true);
    } catch {
      setError("home.social.reportFailed");
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Text role="body">{t("place.report.thanks")}</Text>
        <Button label="Done" onPress={onSent} />
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.page}>
      {REPORT_REASONS.map((row) => (
        <Pressable key={row.key} accessibilityRole="radio" accessibilityState={{ checked: reason === row.key }} onPress={() => setReason(row.key)} style={styles.row}>
          <Text role="body" tone={reason === row.key ? "ink" : "muted"}>
            {reason === row.key ? "● " : "○ "}
            {row.label}
          </Text>
        </Pressable>
      ))}
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder={reason === "other" ? t("home.social.reportNeedNote") : t("home.social.reportNote")}
        placeholderTextColor={colors.muted}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        maxLength={NOTE_MAX}
        style={styles.field}
        multiline
      />
      {error ? <Text role="small" tone="danger">{t(error)}</Text> : null}
      <Button label="Send" onPress={() => void send()} busy={busy} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.sm },
  row: { paddingVertical: space.sm },
  field: { letterSpacing: 0,
    minHeight: 80,
    padding: space.md,
    borderRadius: 12,
    backgroundColor: colors.paper,
    color: colors.ink,
    ...type.body,
  },
});
