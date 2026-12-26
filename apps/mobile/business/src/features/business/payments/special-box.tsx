import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { openExternal } from "@/lib/open-external";
import { businessColors as colors, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { AccountRow } from "./account-row";
import { withdrawLine } from "./credit-api";
import { creditLineCase, fullDay, headline, money } from "./credit";
import { LinesTable } from "./credit-lines";
import { attempt } from "./rules";
import { specialLimit, type SpecialPayments } from "./special";

// SPECIAL CAPACITY (MESITA-7726; web-business payments/AccountsCard's second
// row, SpecialBar and CreditLinesTable): the second capacity box of Commerce ›
// Account, under the balance limit's. What Mesita pays for up front, a Menu
// Advance: how much of it is in use, the state of the request, and its own
// history. Drawn only when the server sent `special` (the Special gate is
// on). A request is sent from the web console, which this opens, as the
// balance limit's is. Every number is the server's.

const KNOWN = new Set(["not_owner", "not_pending", "kind_mismatch"]);
const SUPPORT = "mailto:support@mesita.ai?subject=Mesita%20Capital";

export function SpecialBox({
  placeId,
  special,
  currency,
  agreementSigned,
  refetch,
  onError,
  onSign,
  t,
  lng,
  canEdit,
  setup = false,
}: {
  placeId: string;
  special: SpecialPayments;
  currency: string;
  agreementSigned: boolean;
  /** Reads the page again; false when the read failed. */
  refetch: () => Promise<boolean>;
  onError: (message: string | null) => void;
  /** Opens the Merchant agreement's row (the terms come first). */
  onSign: () => void;
  t: BusinessT;
  lng: string;
  canEdit: boolean;
  /** MESITA-7752: the second row of setup's third step: marked optional, its
   *  Request the quiet one, and no table of requests. */
  setup?: boolean;
}) {
  const [withdrawing, setWithdrawing] = useState(false);
  const cap = special.capacity;
  // MESITA-7792: set instead of `cap` while a purchase paid to a former owner
  // is open. No whole figure: no "free" amount and no bar.
  const partial = special.capacity_partial;
  const lines = special.lines;
  const live = lines.some((l) => l.state === "live");
  const pending = lines.find((l) => l.state === "pending") ?? null;
  const room = cap && live ? headline(cap.limit_cents, cap.used_cents) : null;
  const rowCase = creditLineCase({
    limit: specialLimit(special),
    lines,
    catalog: special.catalog,
    currency,
    canEdit,
    agreementSigned,
    formatDay: (iso) => fullDay(iso, lng),
    t,
    special: true,
  });
  // business.mesita.ai's own page, where the request is sent.
  const request = () => void openExternal(`https://business.mesita.ai/places/${placeId}/payments/setup#special-capacity`);

  function askWithdraw() {
    if (!pending) return;
    Alert.alert(t("credit.withdrawTitle"), t("credit.withdrawConfirm"), [
      { text: "Keep it", style: "cancel" },
      {
        text: "Withdraw",
        style: "destructive",
        onPress: () => {
          setWithdrawing(true);
          void attempt(withdrawLine(placeId, pending.id, "special")).then(async (r) => {
            setWithdrawing(false);
            // The outcome of a failed withdraw is unknown: show what the server holds first.
            const read = await refetch();
            if (!r.ok) return onError(!r.code || !KNOWN.has(r.code) ? `${r.error} (line ${pending.id.slice(0, 8)})` : r.error);
            if (!read) onError(t("credit.savedReload"));
          });
        },
      },
    ]);
  }

  return (
    <>
      <AccountRow
        label={setup ? `${t("commerce.label.specialCapacity")} · ${t("commerce.label.optional")}` : t("commerce.label.specialCapacity")}
        status={rowCase.state}
        actions={
          rowCase.action === "request" ? (
            <Pill primary={!setup} label={t("commerce.label.request")} disabled={withdrawing} onPress={request} />
          ) : rowCase.action === "request_more" ? (
            <Pill label={t("credit.bar.requestMore")} disabled={withdrawing} onPress={request} />
          ) : rowCase.action === "withdraw" ? (
            <Pill label={withdrawing ? "Withdrawing…" : "Withdraw"} disabled={withdrawing} onPress={askWithdraw} />
          ) : null
        }
      >
        {room && cap ? (
          <Text role="label" tone={room.over ? "danger" : "ink"} style={styles.num}>
            {t(room.over ? "credit.special.bar.over" : "credit.special.bar.left", { amount: money(room.cents, cap.currency) })}
          </Text>
        ) : null}
        <Text role="small" tone="muted">
          {t("credit.special.bar.sub")}
        </Text>
        {rowCase.line ? (
          <Text role="small" tone="muted">
            {rowCase.line}
          </Text>
        ) : null}
        {rowCase.link && !(setup && rowCase.link.to === "agreement") ? (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => (rowCase.link?.to === "agreement" ? onSign() : void openExternal(SUPPORT))}>
            <Text role="small" style={styles.link}>
              {rowCase.link.label}
            </Text>
          </Pressable>
        ) : null}
        {rowCase.reason ? (
          <View style={styles.reason}>
            <Text role="caption" tone="statusRedInk">
              Reason: {rowCase.reason}
            </Text>
          </View>
        ) : null}
        {room && cap ? (
          <>
            <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={[room.over ? styles.over : styles.used, { width: `${cap.limit_cents > 0 ? Math.min(100, (cap.used_cents / cap.limit_cents) * 100) : 100}%` }]} />
            </View>
            <Text role="caption" tone="muted" style={styles.num}>
              {t("credit.special.bar.held", { held: money(cap.used_cents, cap.currency), limit: money(cap.limit_cents, cap.currency) })}
            </Text>
          </>
        ) : !cap && partial && live ? (
          <Text role="caption" tone="muted" style={styles.num}>
            {t("credit.special.bar.heldPartial", { held: money(partial.used_cents, partial.currency), limit: money(partial.limit_cents, partial.currency) })}
          </Text>
        ) : null}
      </AccountRow>

      {setup ? null : <LinesTable lines={lines} t={t} lng={lng} special />}
    </>
  );
}

const styles = StyleSheet.create({
  num: { fontVariant: ["tabular-nums"] },
  link: { color: colors.ink, fontWeight: "600", textDecorationLine: "underline" },
  reason: { marginTop: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: colors.statusRed },
  bar: { marginTop: space.sm, height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: colors.fill },
  used: { height: "100%", backgroundColor: colors.ink },
  over: { height: "100%", backgroundColor: colors.danger },
});
