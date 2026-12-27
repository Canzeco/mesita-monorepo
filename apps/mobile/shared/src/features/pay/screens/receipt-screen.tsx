import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, ScrollView, StyleSheet, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { moneyLabel } from "@/generated/shared/lib/money";
import { PageLoading } from "@/components/page-loading";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { Icon, PremierSeal } from "@/components/icon";
import { Text } from "@/components/text";
import { useCapabilities } from "@/features/auth";
import { moment } from "@/lib/clock";
import { copy } from "@/lib/copied";
import { EdgeError } from "@/lib/edge";
import { useLocale, useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, disabledOpacity, radius, space } from "@/theme";

import { getReceipt } from "../api";
import { notOnAccount, partRefund, proofPhase, proofWatches } from "../proof";

// A PAID BILL'S PROOF, /tickets/receipt?id=<paymentId>
// (MESITA-3459): the total and the tip under
// it, the place and its seal, "Paid · HH:mm" turning "Seen · HH:mm" when
// staff scan, a live clock, the ticket, and the QR staff scan last. While
// unseen it reads every 5 s while the app is in front, for 15 minutes at
// most; two failed reads say "Reconnecting". A payment still open reads
// "Confirming…" for 30 s, then "Still confirming" with Refresh. A 403/404
// says it isn't on this account and stops.

const POLL_MS = 5_000;
const POLL_STOP_AFTER_MS = 15 * 60_000;
const CONFIRM_PATIENCE_MS = 30_000;

export function ReceiptScreen({ id }: { id: string }) {
  const t = useT();
  // MESITA-7700: no Premier seal while Premier is off.
  const premierOn = useCapabilities().premier;
  const locale = useLocale();
  const router = useRouter();
  const [startedAt] = useState(() => Date.now());
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setActive(state === "active"));
    return () => sub.remove();
  }, []);
  const [now, setNow] = useState(() => Date.now());
  const query = useQuery({
    queryKey: ["receipt", id],
    queryFn: ({ signal }) => getReceipt(id, signal),
    enabled: id.length > 0,
    retry: (count, err) => !notOnAccount(err) && count < 2,
    refetchInterval: (q) => {
      const proof = q.state.data;
      if (!proof || notOnAccount(q.state.error) || !active) return false;
      return proofWatches(proof) && Date.now() - startedAt <= POLL_STOP_AFTER_MS ? POLL_MS : false;
    },
  });
  const proof = query.data ?? null;
  const phase = proof ? proofPhase(proof) : null;
  const confirming = phase === "confirming";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setSlow(true), CONFIRM_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [confirming]);
  // The live clock under a paid proof (staff read it against their own).
  const ticking = phase === "paid";
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const [refreshing, setRefreshing] = useState(false);
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/pay"));

  // A read refused as not this guest's, now or after it first answered.
  const gone = notOnAccount(query.error);
  if (gone) {
    return (
      <EmptyState
        icon="receipt"
        title={t("pay.proof.openFailed")}
        message={query.error instanceof EdgeError && query.error.status === 404 && !proof ? t("pay.proof.notHere") : t("pay.proof.notYours")}
        action={{ label: t("app.label.done"), onPress: leave }}
      />
    );
  }
  if (!proof) {
    if (query.isError) {
      return <EmptyState icon="receipt" title={t("pay.proof.openFailed")} message={t("pay.checkConnection")} action={{ label: t("app.label.tryAgain"), onPress: () => void query.refetch() }} />;
    }
    return <PageLoading />;
  }

  const m = (cents: number) => moneyLabel(cents, proof.currency);
  const seen = proof.seenAt;
  const reconnecting = query.isRefetchError || query.failureCount >= 2;
  const part = partRefund(proof);
  const refundLine = phase === "refunded" ? "Refunded" : part ? (part.cents ? `Refunded ${m(part.cents)}` : "Partly refunded") : null;
  const refresh = () => {
    setRefreshing(true);
    void query
      .refetch()
      .then((r) => {
        if (r.isError && !notOnAccount(r.error)) toast(t("pay.checkConnection"));
      })
      .finally(() => setRefreshing(false));
  };

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {proof.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <View style={styles.card}>
        {confirming ? (
          slow ? (
            <>
              <Text role="label" accessibilityLiveRegion="polite">{t("pay.proof.stillConfirming")}</Text>
              <Text role="small" tone="muted" style={styles.center}>{t("pay.proof.placeSlow")}</Text>
            </>
          ) : (
            <Text role="label" accessibilityLiveRegion="polite">{t("pay.label.confirming")}</Text>
          )
        ) : phase === "closed" ? (
          <Text role="label" accessibilityLiveRegion="polite">{t("pay.proof.failed")}</Text>
        ) : phase === "review" ? (
          <Text role="label" accessibilityLiveRegion="polite">{t("pay.proof.review")}</Text>
        ) : phase === "paid" && !seen ? (
          <Text role="label" tone="muted">{t("pay.proof.showStaff")}</Text>
        ) : null}
        <Text role="hero">{m(proof.amountCents + proof.tipCents)}</Text>
        {proof.tipCents > 0 ? <Text role="small" tone="muted">{t("pay.tab.plusTip", { bill: m(proof.amountCents), tip: m(proof.tipCents) })}</Text> : null}
        {/* An older receipt may carry a card part (none since MESITA-4708). */}
        {proof.cardCents > 0 && proof.creditCents > 0 ? (
          <Text role="caption" tone="muted">{t("pay.proof.parts", { credit: m(proof.creditCents), card: m(proof.cardCents) })}</Text>
        ) : null}
        {refundLine ? <Text role="label" tone="muted">{refundLine}</Text> : null}
        <View style={styles.place}>
          <Text role="strong" numberOfLines={1}>{proof.place}</Text>
          {/* The one mark after a place name: Premier's red seal. */}
          {proof.premier && premierOn ? <PremierSeal size={16} /> : null}
        </View>
        {phase === "paid" && proof.paidAt ? (
          <View style={[styles.status, reconnecting && !seen && styles.faded]} accessibilityLiveRegion="polite">
            {seen ? <Icon name="check-circle-2" size={16} /> : null}
            <Text role="small">
              {seen ? t("pay.label.seen", { seen: moment(seen, now) }) : t("pay.label.paid3", { paidAt: moment(proof.paidAt, now) })}
              {reconnecting && !seen ? ` · ${t("pay.proof.reconnecting")}` : ""}
            </Text>
          </View>
        ) : null}
        {phase === "paid" ? (
          <Text role="title" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.clock}>
            {new Date(now).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </Text>
        ) : null}
        {proof.ticket ? <Text role="small" tone="muted">{t("pay.label.ticket", { ticket: proof.ticket })}</Text> : null}
        {/* MESITA-8051: Stripe's reference of the card payment; a tap copies it. */}
        {proof.paymentRef ? (
          <Text role="caption" tone="muted" numberOfLines={1} ellipsizeMode="middle" accessibilityRole="button" accessibilityLabel={t("tickets.look.copyReference")} onPress={() => copy(proof.paymentRef ?? "")} suppressHighlighting>
            {`${t("tickets.look.reference")} ${proof.paymentRef}`}
          </Text>
        ) : null}
        {phase !== "refunded" && proof.proofUrl ? (
          <View style={[styles.qr, seen ? styles.faded : null]} accessibilityLabel={t("pay.proof.qrLabel")} accessibilityRole="image">
            <QRCode value={proof.proofUrl} size={220} />
          </View>
        ) : null}
      </View>
      {confirming && slow ? <Button label={refreshing ? t("pay.label.refreshing") : t("pay.label.refresh")} kind="secondary" busy={refreshing} onPress={refresh} /> : null}
      <Button label={t("app.label.done")} kind={confirming ? "quiet" : "primary"} onPress={leave} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.xs, alignItems: "center" },
  center: { textAlign: "center" },
  place: { flexDirection: "row", alignItems: "center", gap: space.xs, marginTop: space.sm },
  status: { flexDirection: "row", alignItems: "center", gap: space.xs },
  faded: { opacity: disabledOpacity },
  clock: { fontVariant: ["tabular-nums"] },
  qr: { marginTop: space.md, padding: space.sm, backgroundColor: colors.onInk, borderRadius: radius.xl },
});
