import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { TextArea } from "@/components/text-area";
import { space } from "@/theme";

import type { BusinessT } from "../access/words";
import { attempt } from "../payments/rules";
import { reportGuest } from "./api";

const NOTE_MAX = 1000;

/** REPORT A GUEST (MESITA-7148, web-business ReportGuest): inside that
 *  guest's sheet on Customers, in place of their figures: what happened, then
 *  Send. Mesita reads it; the guest is not told and nothing changes for them. */
export function ReportGuest({ placeId, customer, t, onBack }: { placeId: string; customer: string; t: BusinessT; onBack: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const send = async () => {
    if (busy || !note.trim()) return;
    setBusy(true);
    setError(null);
    const r = await attempt(reportGuest(placeId, customer, note.trim()));
    setBusy(false);
    if (r.ok) return setSent(true);
    setError(r.code === "too_many_reports" ? t("customers.reportTooMany") : r.error);
  };

  if (sent) {
    return (
      <View style={styles.box}>
        <Text role="small" accessibilityLiveRegion="polite">
          {t("customers.reportSent")}
        </Text>
        <Button kind="grey" label={t("customers.reportBack")} onPress={onBack} />
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <TextArea label={t("customers.reportWhat")} value={note} onChange={setNote} max={NOTE_MAX} rows={4} disabled={busy} />
      <Text role="small" tone="muted">
        {t("customers.reportHint")}
      </Text>
      {error ? (
        <Text role="small" tone="danger" accessibilityLiveRegion="assertive">
          {error}
        </Text>
      ) : null}
      <Button label={t("customers.reportSend")} busy={busy} disabled={!note.trim()} onPress={() => void send()} />
      <Button kind="grey" label={t("customers.reportBack")} disabled={busy} onPress={onBack} />
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: space.md } });
