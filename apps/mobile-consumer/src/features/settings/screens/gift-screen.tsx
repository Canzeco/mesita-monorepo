import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, space } from "@/theme";

import { backToTickets } from "../back-to-tickets";
import { getGift, giftOutcome, giftSentence, giftStep, readyIn, takeBackGift, type Gift } from "../gift";
import { useLocale, useT } from "@/lib/i18n/useT";

const STEPS = ["Send", "Receive", "Receipt"] as const;

/** The date and time in the phone's language (MESITA-5951): "Sat, Dec 5 ·
 *  7:30 PM", "sáb, 5 dic · 19:30". */
function when(iso: string, lng: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  const tag = lng === "en" ? "en-US" : lng;
  const day = date.toLocaleDateString(tag, { weekday: "short", month: "short", day: "numeric" });
  const time = date.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit" });
  return `${day} · ${time}`;
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text role="caption" tone="muted">{label}</Text>
      <Text role="label">{value}</Text>
    </View>
  );
}

function Body({ gift, step, now }: { gift: Gift; step: number; now: number }) {
  const t = useT();
  const locale = useLocale();
  const amount = moneyLabel(gift.amountCents, gift.currency);
  const from = gift.sender.you ? t("tickets.gift.you") : gift.sender.name || t("tickets.gift.someone");
  const to = gift.recipient ? (gift.recipient.you ? t("tickets.gift.you") : gift.recipient.name || t("tickets.gift.aFriend")) : t("tickets.gift.nobody");
  return (
    <View style={styles.body}>
      <Text role="title">{giftSentence(gift)}</Text>
      {/* The row's one status, word and colour, from the catalog (MESITA-5580).
          A hold on the credit is a fact on the Received panel, never a status. */}
      <View style={styles.status}><StatusBox status={gift.state} /></View>
      <Text role="small" tone="muted">{gift.place}</Text>
      {step === 0 ? (
        <View style={styles.panel}>
          <Text role="strong">Sent</Text>
          <Line label={t("tickets.gift.from")} value={from} />
          <Line label={t("tickets.gift.when")} value={when(gift.createdAt, locale)} />
          <Line label={t("tickets.gift.amount")} value={amount} />
        </View>
      ) : null}
      {step === 1 ? (
        <View style={styles.panel}>
          <Text role="strong">Received</Text>
          {gift.status === "open" ? <Line label={t("tickets.gift.takenBy")} value={t("tickets.gift.nobodyYet")} /> : null}
          {gift.status === "taken_back" ? (
            <>
              <Line label={t("tickets.gift.takenBy")} value={t("tickets.gift.nobody")} />
              {gift.takenBackAt ? <Line label={t("tickets.gift.takenBack")} value={when(gift.takenBackAt, locale)} /> : null}
            </>
          ) : null}
          {gift.status !== "open" && gift.status !== "taken_back" ? (
            <>
              <Line label={t("tickets.gift.takenBy")} value={to} />
              {gift.claimedAt ? <Line label={t("tickets.gift.when")} value={when(gift.claimedAt, locale)} /> : null}
              {gift.availableAt && Date.parse(gift.availableAt) > now ? <Line label={t("tickets.gift.readyToSpend")} value={t("tickets.gift.inTime", { time: readyIn(gift.availableAt, now) })} /> : null}
            </>
          ) : null}
        </View>
      ) : null}
      {step === 2 ? (
        <>
          <Text role="strong">{giftOutcome(gift)}</Text>
          <View style={styles.panel}>
            <Text role="strong">{t("tickets.gift.details")}</Text>
            <Line label={t("tickets.gift.from")} value={from} />
            <Line label={t("tickets.gift.to")} value={to} />
            <Line label={t("tickets.gift.amount")} value={amount} />
          </View>
        </>
      ) : null}
    </View>
  );
}

/** Send, Receive, and Receipt. Taking a gift back stays on the web. */
// Catalog keys (MESITA-5833), the web's pay.giftRefusal.
const REFUSAL: Record<string, string> = {
  claimed: "pay.giftRefusal.claimed",
  taken_back: "pay.giftRefusal.taken_back",
  gone: "pay.giftRefusal.gone",
};

export function GiftScreen({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const [picked, setPicked] = useState<{ status: string; view: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const query = useQuery({ queryKey: ["gift", id], queryFn: ({ signal }) => getGift(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const gift = query.data;
  if (!gift) return <View style={styles.missing}><Text role="body">{t("tickets.gift.goneDot")}</Text></View>;
  const at = giftStep(gift);
  const step = picked && picked.status === gift.status ? picked.view : at;
  const go = (view: number) => setPicked({ status: gift.status, view });
  const takeBack = () => {
    const amount = moneyLabel(gift.amountCents, gift.currency);
    Alert.alert(t("tickets.gift.takeBackAmount", { amount }), t("tickets.gift.takeBackBody", { place: gift.place }), [
      { text: "Keep it open", style: "cancel" },
      {
        text: "Take it back",
        onPress: () => {
          setBusy(true);
          setSaid(null);
          void takeBackGift(gift.id)
            .then((row) => {
              setSaid(t("pay.send.backInBalance", { amount: moneyLabel(row.amountCents, row.currency) }));
              void query.refetch();
            })
            .catch((err: unknown) => {
              const code = err instanceof EdgeError ? err.code : "";
              setSaid(t(REFUSAL[code] ?? "pay.send.takeBackFailed"));
              void query.refetch();
            })
            .finally(() => setBusy(false));
        },
      },
    ]);
  };
  const primary = step < at
    ? { label: "Next", onPress: () => go(step + 1) }
    : gift.sender.you && gift.status === "open"
      ? { label: busy ? "Taking it back…" : "Take back", onPress: takeBack }
      : gift.recipient?.you && gift.status === "claimed"
        ? { label: "Open the Loyalty Card", onPress: () => router.push({ pathname: "/wallet/place/[id]", params: { id: gift.placeId } }) }
        : { label: "Done", onPress: () => backToTickets(router, "gifts") };
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.page}>
        <Body gift={gift} step={step} now={now} />
        {said ? <Text role="small">{said}</Text> : null}
        <Button label={primary.label} busy={busy} onPress={primary.onPress} />
      </ScrollView>
      <View style={styles.steps}>
        {STEPS.map((label, index) => (
          <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: step === index }} onPress={() => go(index)} style={styles.step}>
            <Text role="caption" tone={step === index ? "ink" : "muted"}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
  body: { gap: space.sm },
  status: { flexDirection: "row" },
  panel: { backgroundColor: colors.paper, borderRadius: 16, padding: space.md, gap: space.sm },
  line: { gap: 2 },
  missing: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.lg },
  steps: { flexDirection: "row", backgroundColor: colors.paper, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  step: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" },
});
