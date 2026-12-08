import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { walletQuery } from "@/features/wallet";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale, useT } from "@/lib/i18n/useT";
import { checkoutLines } from "@/generated/shared/lib/credits-help";
import { colors, pressedStyle, radius, space } from "@/theme";

import { backToTickets } from "../back-to-tickets";
import { CopyId } from "../components/copy-id";
import { creditFrom, type Credit } from "../credit";
import { readyIn } from "../gift";

/** One line of a panel; with `onPress`, a link (the web's TicketLine href);
 *  `trailing` sits after the value (a copy button). */
function Line({ label, value, sub, onPress, trailing }: { label: string; value: string; sub?: string | null; onPress?: () => void; trailing?: ReactNode }) {
  const body = (
    <>
      <View style={styles.words}>
        <Text role="small">{label}</Text>
        {sub ? <Text role="caption" tone="muted">{sub}</Text> : null}
      </View>
      {value ? <Text role="label">{onPress ? `${value} ›` : value}</Text> : null}
      {trailing}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="link" onPress={onPress} style={({ pressed }) => [styles.line, pressed && pressedStyle]}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.line}>{body}</View>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.panel}>
      <Text role="strong">{title}</Text>
      {children}
    </View>
  );
}

/** The place's name, a link to the place (the web's TicketHero placeHref). */
function PlaceName({ credit }: { credit: Credit }) {
  const router = useRouter();
  const id = credit.placeLinkId;
  if (!id) return <Text role="body">{credit.place}</Text>;
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/place/[id]", params: { id } })}>
      <Text role="body">{`${credit.place} ›`}</Text>
    </Pressable>
  );
}

function RefundBody({ credit }: { credit: Credit }) {
  const router = useRouter();
  const t = useT();
  const card = credit.refundCard;
  if (!card) return null;
  const original = card.original;
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {credit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <Text role="title">{credit.headline}</Text>
      <View style={styles.status}><StatusBox status={credit.state} /></View>
      <PlaceName credit={credit} />
      <Text role="caption" tone="muted">{credit.when}</Text>
      {credit.note ? <Text role="small" tone="muted">{credit.note}</Text> : null}
      <Panel title={t("tickets.credit.timeline")}>
        {card.bought ? <Line label={t("tickets.credit.bought")} value={card.bought.value} sub={card.bought.when} /> : null}
        <Line label="Refunded" value={card.amount} sub={card.refundedOn} />
      </Panel>
      <Panel title={t("tickets.entry.refund")}>
        <Line label={t("tickets.credit.refundedAmount")} value={card.amount} />
        {card.taken ? <Line label={t("tickets.credit.takenBack")} value={card.taken} /> : null}
        <Line label={t("tickets.credit.refundedOn")} value={card.refundedOn} />
        {/* The original purchase opens its own ticket (the web's CreditEntry, MESITA-6292). */}
        {original ? (
          <Line
            label={t("tickets.credit.original")}
            value={original.value}
            sub={original.when}
            onPress={() => router.push({ pathname: "/me/credit", params: { placeId: credit.placeId, entry: original.key } })}
          />
        ) : null}
        <Line
          label={t("tickets.credit.number")}
          value={card.purchase}
          trailing={credit.purchaseId ? <CopyId id={credit.purchaseId} label={t("tickets.credit.copyNumber")} /> : null}
        />
      </Panel>
      <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/wallet/place/[id]", params: { id: credit.placeId } })}>
        <Text role="button">Open the Loyalty Card</Text>
      </Pressable>
    </ScrollView>
  );
}

function Body({ credit, now }: { credit: Credit; now: number }) {
  const t = useT();
  const router = useRouter();
  const locale = useLocale();
  if (credit.refundCard) return <RefundBody credit={credit} />;
  const parts = credit.parts;
  const legal = credit.legal ? checkoutLines(credit.legal.copy, locale) : null;
  const refundKey = credit.refundKey;
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {credit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <Text role="title">{credit.headline}</Text>
      <View style={styles.status}><StatusBox status={credit.state} /></View>
      <PlaceName credit={credit} />
      <Text role="caption" tone="muted">{credit.when}</Text>
      {credit.note ? <Text role="small" tone="muted">{credit.note}</Text> : null}
      {credit.hold ? <Text role="small" tone="muted">{t("tickets.credit.availableOn", { date: credit.hold })}</Text> : null}
      {parts ? (
        // THE TWO PARTS (MESITA-5602), the web ticket's: "Paid · Available
        // now", "Bonus · Available at 18:40" with the wait beside it, then
        // "Available"; their sum is the Total credit.
        <Panel title={t("tickets.credit.yourCredit")}>
          {parts.parts.map((part) => (
            <Line
              key={part.key}
              label={part.label}
              value={part.amount}
              sub={part.releaseAt ? `${part.words} · ${t("tickets.gift.inTime", { time: readyIn(part.releaseAt, now) })}` : part.words}
            />
          ))}
          <Line label={t("tickets.credit.total")} value={parts.total} />
        </Panel>
      ) : credit.bought ? (
        <Panel title={t("tickets.credit.yourCredit")}>
          <Line label={t("tickets.credit.bought")} value={credit.bought} />
          {credit.bonus ? <Line label={t("tickets.entry.bonus")} value={credit.bonus} /> : null}
          {credit.totalCredit ? <Line label={t("tickets.credit.total")} value={credit.totalCredit} /> : null}
        </Panel>
      ) : null}
      {credit.type ? (
        <Panel title={t("tickets.gift.details")}>
          <Line label={t("tickets.credit.type")} value={credit.type} />
        </Panel>
      ) : null}
      {credit.refund ? (
        <Panel title={t("tickets.entry.refund")}>
          {/* The refund opens its own ticket (the web's CreditEntry, MESITA-6292). */}
          <Line
            label={t("tickets.credit.refundTicket")}
            value={credit.refund}
            sub={credit.refundWhen}
            onPress={refundKey ? () => router.push({ pathname: "/me/credit", params: { placeId: credit.placeId, entry: refundKey } }) : undefined}
          />
        </Panel>
      ) : null}
      <Panel title={t("tickets.credit.balanceAt", { place: credit.place })}>
        <Line label={t("tickets.credit.available")} value={credit.available} />
        {credit.pending ? <Line label="Pending" value={credit.pending} /> : null}
        <Line label={t("tickets.credit.spendNow")} value={credit.spendable} />
      </Panel>
      {credit.purchase ? (
        <Panel title={t("tickets.credit.purchase")}>
          <Line
            label={t("tickets.credit.number")}
            value={credit.purchase}
            trailing={credit.purchaseId ? <CopyId id={credit.purchaseId} label={t("tickets.credit.copyNumber")} /> : null}
          />
        </Panel>
      ) : null}
      {legal ? (
        // NOT REFUNDABLE, INVOICE FROM THE PLACE (MESITA-5655), the web
        // ticket's two lines from the wallet read's checkout_copy.
        <View testID="credit-legal">
          <Text role="caption" tone="muted">{legal.noRefund}</Text>
          <Text role="caption" tone="muted">{legal.invoice}</Text>
        </View>
      ) : null}
      {credit.canPay ? (
        // Pay at this place (the web's payCode from=<place>, MESITA-6292).
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/pay/code", params: { placeId: credit.placeId } })} style={styles.action}>
          <Text role="label" tone="onInk">{t("pay.payBill")}</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/wallet/place/[id]", params: { id: credit.placeId } })}>
        <Text role="label">Open the Loyalty Card</Text>
      </Pressable>
      {credit.canGift ? (
        <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/wallet/place/[id]/send", params: { id: credit.placeId } })}>
          <Text role="label" tone="muted">Gift credit</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

/** One credit ticket: what was paid, what is available, and its Gift credit. */
export function CreditScreen({ placeId, entryKey }: { placeId: string; entryKey: string }) {
  const t = useT();
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const query = useQuery({
    ...walletQuery((read) => creditFrom(read, placeId, entryKey, now)),
    enabled: placeId.length > 0 && entryKey.length > 0,
  });
  const copy = useErrorCopy(query.error);
  // A gift line whose gift the read holds is that gift's page (the web's
  // CreditEntry, MESITA-4066): the ticket forwards there, in its place.
  const giftId = query.data?.giftId ?? null;
  useEffect(() => {
    if (giftId) router.replace({ pathname: "/me/gift", params: { id: giftId } });
  }, [giftId, router]);
  if (!placeId || !entryKey) {
    return (
      <View style={styles.missing}>
        <Text role="title">{t("tickets.credit.gone")}</Text>
        <Text role="small" tone="muted">{t("tickets.moved")}</Text>
        <Pressable accessibilityRole="button" onPress={() => backToTickets(router, "vouchers")}>
          <Text role="label">Back to Tickets</Text>
        </Pressable>
      </View>
    );
  }
  if (query.isPending || giftId) return <Skeleton style={styles.fill} />;
  if (query.isError) {
    return <ErrorState title={t("tickets.credit.loadFailed")} message={t("bookings.list.checkConnection")} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  }
  if (!query.data) {
    return (
      <View style={styles.missing}>
        <Text role="title">{t("tickets.credit.gone")}</Text>
        <Text role="small" tone="muted">{t("tickets.moved")}</Text>
        <Pressable accessibilityRole="button" onPress={() => backToTickets(router, "vouchers")}>
          <Text role="label">Back to Tickets</Text>
        </Pressable>
      </View>
    );
  }
  return <Body credit={query.data} now={now} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
  status: { flexDirection: "row" },
  panel: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.md, gap: space.sm },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
  words: { flex: 1, gap: 2 },
  action: { minHeight: 48, borderRadius: radius.lg, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  missing: { flex: 1, backgroundColor: colors.page, padding: space.lg, gap: space.md, justifyContent: "center" },
});
