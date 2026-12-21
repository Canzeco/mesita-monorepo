import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useNavigation } from "expo-router";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PageLoading } from "@/components/page-loading";
import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { StatusBox } from "@/components/status-box";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { clock } from "@/lib/clock";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { catalogStatus } from "@/lib/ticket-status";
import { toast } from "@/lib/toast";
import { colors, disabledOpacity, pressedStyle, radius, space, text, tileHeight } from "@/theme";

import { runCardCheck } from "../bank-check";
import { amountsFor, BID_REFUSAL, BIDS_KEY, bidAgain, bidCurrencyFor, bidMinutes, bonusCentsAt, middleAmount, cardActionOf, liveBid, pctLabel, sendBid, wholePct, type Bid, type BidAgain, type BidRules, type BidsRead } from "../bids";
import { defaultCardId, LAST_CARD_KEY, readLastCard } from "../last-card";
import { cardDots } from "../method";
import { useBids, useSavedCards } from "../use-bids";
import { LiveBid } from "./bid-live";
import { PickCardSheet } from "./change-card-sheet";
import { PickPlacesSheet } from "./pick-places-sheet";

/** BID CREDITS (MESITA-6543; the canvas Pato approved, MESITA-6779): Send a bid, then
 *  the bid itself as it lives (the bonus falling every second, Cancel),
 *  is accepted (who, the credit, when the bonus is ready, See the ticket) or
 *  ends (no place in time; nothing charged). The blue is Bid Credits'
 *  everywhere. Behind the `bids` flag: off, the screen says Bids are not
 *  available yet. */
export function BidScreen({ againId, onAddCard, onHow, onTicket }: { againId?: string; onAddCard: () => void; onHow: () => void; onTicket: (bidId: string) => void }) {
  const t = useT();
  const { query, at } = useBids();
  const copy = useErrorCopy(query.error);
  // The bid this screen follows: the one just sent, or the live one.
  const [followId, setFollowId] = useState<string | null>(null);
  const data = query.data;
  // Send it again (MESITA-6770): an expired or failed bid's amount and
  // places, from its Ended screen or its ticket (`againId`), seed Send a bid.
  const [again, setAgain] = useState<BidAgain | null>(null);
  const [seeded, setSeeded] = useState(false);
  if (!seeded && againId && data) {
    setSeeded(true);
    const old = data.bids.find((b) => b.id === againId);
    if (old) setAgain(bidAgain(old, data));
  }
  // A live bid found on arrival is followed from then on (adjusted during
  // render, never in an effect): once a place accepts it or it ends, it is no
  // longer live, and without this the screen would drop back to Send a bid
  // instead of showing Accepted or Ended.
  const arrivedLive = followId === null && data ? liveBid(data.bids) : null;
  if (arrivedLive) setFollowId(arrivedLive.id);
  const followed = data ? ((followId ? data.bids.find((b) => b.id === followId) : null) ?? liveBid(data.bids)) : null;
  // The header names what is on the screen.
  const navigation = useNavigation();
  const title = followed?.status === "live" ? t("bids.live.title") : t("pay.label.bidCredits");
  useLayoutEffect(() => {
    navigation.setOptions({ title });
  }, [navigation, title]);

  if (query.isPending) return <PageLoading />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  if (!data) {
    return (
      <View style={[styles.fill, styles.center]}>
        <Text role="body" tone="muted">{t("bids.notAvailable")}</Text>
      </View>
    );
  }
  if (followed) {
    const onAgain = () => {
      setAgain(bidAgain(followed, data));
      setFollowId("");
    };
    return <BidFollow bid={followed} read={data} onAgain={onAgain} onTicket={() => onTicket(followed.id)} onAddCard={onAddCard} />;
  }
  // Keyed by the seed, so each Send it again starts from its own bid.
  return <SendBid key={again?.bidId ?? "new"} read={data} at={at} again={again} onSent={(id) => setFollowId(id)} onAddCard={onAddCard} onHow={onHow} />;
}

// ── Send a bid ──────────────────────────────────────────────────────────────

function SendBid({ read, at, again, onSent, onAddCard, onHow }: { read: BidsRead; at: { lat: number; lng: number } | null; again: BidAgain | null; onSent: (id: string) => void; onAddCard: () => void; onHow: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const rules = read.rules;
  const [picked, setPicked] = useState<Set<string>>(() => new Set(again?.placeIds ?? []));
  // MESITA-6773: one currency per bid, its places'. Picked places decide it,
  // else the nearest place's; Pick places lists only places in it, and the
  // amounts are its own.
  const currency = bidCurrencyFor(read.places, picked, rules);
  const amounts = amountsFor(rules, currency);
  const [chosenAmount, setAmount] = useState<number | null>(again ? again.amountCents : null);
  const amount = chosenAmount !== null && amounts.includes(chosenAmount) ? chosenAmount : middleAmount(amounts);
  const [showProfile, setShowProfile] = useState(false);
  const [picking, setPicking] = useState(false);
  // The card picked here; none picked, the guest's usual one.
  const [chosenCard, setChosenCard] = useState<string | null>(null);
  // A failed bid's card was declined: Send it again opens the cards on
  // "Pick another card", nothing picked.
  const [choosing, setChoosing] = useState(again?.newCard ?? false);
  // One request id per bid: a retry after a lost answer is the same bid.
  const requestId = useRef(Crypto.randomUUID());
  const method = useSavedCards();
  const lastCard = useQuery({ queryKey: LAST_CARD_KEY, queryFn: readLastCard, staleTime: Infinity });
  const cards = method.data?.cards ?? [];
  const cardId = method.data ? defaultCardId(cards, lastCard.data ?? null) : null;
  const card = cards.find((c) => c.id === chosenCard) ?? cards.find((c) => c.id === cardId) ?? null;
  // A place the server no longer lists, or in another currency, drops out
  // of the pick.
  const inCurrency = read.places.filter((p) => p.currency === currency);
  const listed = new Set(inCurrency.map((p) => p.place_id));
  const pickedIds = [...picked].filter((id) => listed.has(id));
  const names = inCurrency.filter((p) => picked.has(p.place_id)).map((p) => p.name ?? t("bids.ticket.aPlace"));

  const send = useMutation({
    // The server checks the card with its bank first (MESITA-6760). A bank that
    // wants the guest gets its check here, then the same bid is sent again.
    mutationFn: async () => {
      const once = () => sendBid({ requestId: requestId.current, amountCents: amount, currency, placeIds: pickedIds, cardId: card?.id ?? "", showProfile });
      try {
        return await once();
      } catch (err) {
        const step = cardActionOf(err);
        if (!step) throw err;
        await runCardCheck(step).catch(() => {
          throw err;
        });
        return await once();
      }
    },
    onSuccess: (bid) => {
      requestId.current = Crypto.randomUUID();
      // The sent bid shows at once, before the next read.
      client.setQueriesData<BidsRead | null>({ queryKey: BIDS_KEY }, (prev) =>
        prev ? { ...prev, readAt: Date.now(), bids: [bid, ...prev.bids.filter((b) => b.id !== bid.id)] } : prev,
      );
      onSent(bid.id);
      void client.invalidateQueries({ queryKey: BIDS_KEY });
    },
    onError: (err) => {
      const code = err instanceof EdgeError ? err.code : "";
      if (code === "live_bid" && err instanceof EdgeError && typeof err.body.bid_id === "string") {
        onSent(err.body.bid_id);
        void client.invalidateQueries({ queryKey: BIDS_KEY });
      }
      // A refused bid is not sent: the next press is a new one.
      if (err instanceof EdgeError && err.kind === "refusal") requestId.current = Crypto.randomUUID();
      toast(t(BID_REFUSAL[code] ?? "bids.refusal.failed"));
    },
  });
  // A bid is a race: it goes to at least min_places places (MESITA-6646).
  const enough = pickedIds.length >= rules.min_places;
  const ready = enough && card !== null && !send.isPending;
  const least = t("bids.pick.min", { count: rules.min_places });
  const sendTo = enough ? names.join(", ") : [pickedIds.length > 0 ? t("bids.placeCount", { count: pickedIds.length }) : null, least].filter(Boolean).join(" · ");
  const money = (cents: number) => moneyLabel(cents, currency);

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.blue}>
          <View style={styles.offer}>
            <View style={styles.grow}>
              <Text role="voucherSize" tone="onBid" style={styles.kicker}>{t("bids.yourBid")}</Text>
              <Text role="payLine" tone="onBid">{t("bids.live.pay", { amount: money(amount) })}</Text>
              <Text role="payLine" tone="onBid">{t("bids.atLeast", { amount: money(amount + bonusCentsAt(amount, rules.floor_bps)) })}</Text>
              <Text role="payLine" tone="onBid">{t("bids.upTo", { amount: money(amount + bonusCentsAt(amount, rules.start_bps)) })}</Text>
            </View>
            <View style={styles.range}>
              <Text role="voucherBonus" tone="onBid">{t("bids.bonusFrom")}</Text>
              <Text role="payTitle" tone="onBid" numberOfLines={1} adjustsFontSizeToFit>{t("bids.range", { floor: wholePct(rules.floor_bps), start: wholePct(rules.start_bps) })}</Text>
            </View>
          </View>
          <View style={styles.amounts} accessibilityRole="radiogroup" accessibilityLabel={t("bids.amount")}>
            {amounts.map((cents) => {
              const on = cents === amount;
              return (
                <Pressable
                  key={cents}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => setAmount(cents)}
                  style={({ pressed }) => [styles.amount, on && styles.amountOn, pressed && pressedStyle]}
                >
                  <Text role="payLine" tone="onBid" numberOfLines={1} adjustsFontSizeToFit>{money(cents)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={styles.rows}>
          <Row icon="map-pin" title={t("bids.sendTo")} line={sendTo} onPress={() => setPicking(true)} />
          <Row icon="user" rule title={t("bids.showProfile")} line={t("bids.showProfileLine")} end={<Switch on={showProfile} onPress={() => setShowProfile((v) => !v)} label={t("bids.showProfile")} />} />
          <Row
            icon="card"
            rule
            title={t("pay.method.title")}
            line={card ? cardDots(card) : method.isSuccess ? t("bids.addCard") : ""}
            onPress={card ? () => setChoosing(true) : method.isPending ? undefined : onAddCard}
          />
        </View>
        {again && again.dropped > 0 ? <Text role="small" tone="muted" style={styles.center}>{t("bids.ended.dropped", { count: again.dropped })}</Text> : null}
        <View style={styles.how}>
          <Text role="small" tone="muted" style={styles.center}>{rules.hold_min > 0 ? t("bids.dropsHoldLine", { pct: wholePct(rules.decay_bps_per_min), floor: wholePct(rules.floor_bps), count: rules.hold_min }) : t("bids.dropsLine", { pct: wholePct(rules.decay_bps_per_min * 2) })}</Text>
          <Pressable accessibilityRole="button" onPress={onHow} style={({ pressed }) => [styles.howPill, pressed && pressedStyle]}>
            <Icon strokeWidth={2.5} name="trending-down" size={18} color={colors.bidDeep} />
            <Text role="payLine" tone="bidDeep">{t("bids.how.title")}</Text>
          </Pressable>
        </View>
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.md }]}>
        {/* Faint until enough places are picked and a card is set. */}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready, busy: send.isPending }}
          disabled={!ready}
          onPress={() => send.mutate()}
          style={({ pressed }) => [styles.send, styles.sendOn, !ready && { opacity: disabledOpacity }, pressed && pressedStyle]}
        >
          <Text role="payLine" tone="onBid">{t("bids.send")}</Text>
        </Pressable>
        <Text role="caption" tone="muted" style={styles.center}>{t("bids.onlyWhen")}</Text>
      </View>
      {choosing && method.isSuccess ? (
        <PickCardSheet
          cards={cards}
          current={again?.newCard && chosenCard === null ? null : (card?.id ?? null)}
          onAddCard={() => {
            setChoosing(false);
            onAddCard();
          }}
          onPick={(id) => {
            setChosenCard(id);
            setChoosing(false);
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
      <PickPlacesSheet
        open={picking}
        places={inCurrency}
        picked={picked}
        max={rules.max_places}
        at={at}
        onToggle={(id) =>
          setPicked((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
        onSet={(ids) => setPicked(new Set(ids))}
        onClose={() => setPicking(false)}
      />
    </View>
  );
}

/** One row of the white card: an icon, a bold name over one quiet line, and
 *  a chevron or the row's own control. */
function Row({ icon, title, line, rule = false, end, onPress }: { icon: IconName; title: string; line: string; rule?: boolean; end?: ReactNode; onPress?: () => void }) {
  const body = (
    <>
      <Icon strokeWidth={2.25} name={icon} size={20} />
      <View style={styles.grow}>
        <Text role="payLine">{title}</Text>
        {line ? <Text role="small" tone="muted" numberOfLines={1}>{line}</Text> : null}
      </View>
      {end ?? <Icon strokeWidth={2.25} name="chevron-right" size={18} color={colors.muted} />}
    </>
  );
  if (!onPress) return <View style={[styles.row, rule && styles.rowRule]}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, rule && styles.rowRule, pressed && pressedStyle]}>
      {body}
    </Pressable>
  );
}

// ── The bid as it lives and ends ────────────────────────────────────────────

function BidFollow({ bid, read, onAgain, onTicket, onAddCard }: { bid: Bid; read: BidsRead; onAgain: () => void; onTicket: () => void; onAddCard: () => void }) {
  if (bid.status === "live") return <LiveBid bid={bid} read={read} onAddCard={onAddCard} />;
  if (bid.status === "paid_bonus_pending" || bid.status === "completed") return <AcceptedBid bid={bid} read={read} onTicket={onTicket} />;
  return <EndedBid bid={bid} rules={read.rules} onAgain={onAgain} />;
}

function placeName(read: BidsRead, id: string | null | undefined, fallback: string): string {
  return (id ? read.names[id]?.name : null) ?? read.places.find((p) => p.place_id === id)?.name ?? fallback;
}

function AcceptedBid({ bid, read, onTicket }: { bid: Bid; read: BidsRead; onTicket: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const place = placeName(read, bid.accepted_place_id, t("bids.ticket.aPlace"));
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.titleRow}>
          <Text role="title" style={styles.grow}>{t("bids.accepted.title", { place })}</Text>
          {bid.status ? <StatusBox status={catalogStatus("bid", bid.status)} /> : null}
        </View>
        <View style={[styles.card, styles.wonCard]}>
          <Text role="small" tone="onBid">{t("bids.accepted.credit")}</Text>
          <Text role="heading" tone="onBid" style={text["4xl"]}>{moneyLabel(bid.credit_cents, bid.currency)}</Text>
          <Text role="small" tone="onBid">
            {bid.status === "completed" || !bid.bonus_available_at ? t("bids.accepted.bonusLanded") : t("bids.accepted.bonusReady", { time: clock(bid.bonus_available_at) })}
          </Text>
        </View>
        <Lines
          rows={[
            { label: t("bids.accepted.paid"), value: moneyLabel(bid.amount_cents, bid.currency) },
            { label: t("bids.accepted.bonus"), value: `${pctLabel(bid.bonus_bps)} · ${moneyLabel(bid.bonus_cents, bid.currency)}` },
          ]}
        />
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.sm }]}>
        <Pressable accessibilityRole="button" onPress={onTicket} style={({ pressed }) => [styles.send, styles.black, pressed && pressedStyle]}>
          <Text role="strong" tone="onInk">{t("bids.accepted.seeTicket")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function EndedBid({ bid, rules, onAgain }: { bid: Bid; rules: BidRules; onAgain: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [title, line] =
    bid.status === "cancelled"
      ? [t("bids.ended.cancelledTitle"), t("bids.ended.cancelledLine")]
      : bid.status === "refunded"
        ? [t("bids.ended.refundedTitle"), t("bids.ended.refundedLine")]
        : bid.status === "disputed"
          ? [t("bids.ended.disputedTitle"), t("bids.ended.disputedLine")]
          : bid.status === "failed"
        ? [t("bids.ended.failedTitle"), t("bids.ended.failedLine")]
        : [t("bids.ended.title"), t("bids.ended.line", { minutes: bidMinutes(rules) })];
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.titleRow}>
          <Text role="title" style={styles.grow}>{title}</Text>
          {bid.status ? <StatusBox status={catalogStatus("bid", bid.status)} /> : null}
        </View>
        <View style={styles.card}>
          <Text role="body">{line}</Text>
        </View>
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.sm }]}>
        <Pressable accessibilityRole="button" onPress={onAgain} style={({ pressed }) => [styles.send, styles.sendOn, pressed && pressedStyle]}>
          <Text role="strong" tone="onBid">{t(bid.status === "expired" || bid.status === "failed" ? "bids.ended.sendAgain" : "bids.ended.again")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Label and value rows in one white card. */
function Lines({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <View style={styles.card}>
      {rows.map((row, i) => (
        <View key={row.label} style={[styles.line, i > 0 && styles.lineRule]}>
          <Text role="small" tone="muted">{row.label}</Text>
          <Text role="label" style={styles.lineValue}>{row.value}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  center: { alignItems: "center", justifyContent: "center", textAlign: "center" },
  body: { padding: space.lg, gap: space.md },
  grow: { flex: 1, minWidth: 0 },
  // The blue card: what is paid and what comes, then the three amounts.
  blue: { gap: space.lg, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.bid },
  offer: { flexDirection: "row", alignItems: "center", gap: space.md },
  kicker: { marginBottom: space.xs },
  range: { width: 136, height: 96, borderRadius: radius.base, paddingHorizontal: space.xs, alignItems: "center", justifyContent: "center", gap: space.xs, backgroundColor: colors.payBill },
  amounts: { flexDirection: "row", gap: space.sm },
  amount: { flex: 1, height: tileHeight, paddingHorizontal: space.xs, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.onBidWash },
  amountOn: { backgroundColor: colors.payBill },
  rows: { borderRadius: radius.md, backgroundColor: colors.paper },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.xs },
  rowRule: { borderTopWidth: 1, borderTopColor: colors.fill },
  how: { alignItems: "center", gap: space.md, paddingTop: space.xs },
  howPill: { height: tileHeight, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.xl, borderRadius: radius.full, backgroundColor: colors.onBidSoft },
  foot: { gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  send: { height: tileHeight, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  sendOn: { backgroundColor: colors.bid },
  black: { backgroundColor: colors.payBill },
  // The bid once it is accepted or over, and its ticket's rows.
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  card: { backgroundColor: colors.paper, borderRadius: radius.md, padding: space.lg, gap: space.sm },
  wonCard: { backgroundColor: colors.bid, alignItems: "flex-start" },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.md, paddingVertical: space.xs },
  lineRule: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm },
  lineValue: { flex: 1, textAlign: "right" },
});
