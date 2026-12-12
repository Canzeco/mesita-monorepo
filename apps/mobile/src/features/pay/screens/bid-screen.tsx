import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { useActiveLocation } from "@/features/discovery";
import { moneyLabel, timeOfDay } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { catalogStatus } from "@/lib/ticket-status";
import { toast } from "@/lib/toast";
import { colors, disabledOpacity, pressedStyle, radius, space, text } from "@/theme";

import { readPayMethod } from "../api";
import { runCardCheck } from "../bank-check";
import {
  BID_AMOUNTS,
  BID_REFUSAL,
  BIDS_KEY,
  bidMinutes,
  bonusBpsAt,
  bonusCentsAt,
  cancelBid,
  cardActionOf,
  clockLabel,
  liveBid,
  pctLabel,
  readBids,
  secondsLeftAt,
  sendBid,
  wholePct,
  type Bid,
  type BidRules,
  type BidsRead,
} from "../bids";
import { defaultCardId, LAST_CARD_KEY, readLastCard } from "../last-card";
import { cardTitle } from "../method";
import { ChangeCardSheet } from "./change-card-sheet";
import { PickPlacesSheet } from "./pick-places-sheet";

/** How often a live bid is read again while the screen is in front: a place
 *  that accepts shows within this. */
const LIVE_READ_MS = 5_000;

/** The one query of the bid screens: the rules, the places and the bids. */
export function useBids(enabled = true) {
  const location = useActiveLocation();
  const at = location.location ? { lat: location.location.lat, lng: location.location.lng } : null;
  const focused = useIsFocused();
  const query = useQuery({
    queryKey: [...BIDS_KEY, at ? Math.round(at.lat * 1000) : null, at ? Math.round(at.lng * 1000) : null],
    queryFn: ({ signal }) => readBids(at, signal),
    enabled,
    refetchInterval: (q) => (focused && q.state.data && liveBid(q.state.data.bids) ? LIVE_READ_MS : false),
  });
  return { query, at };
}

/** The guest's saved cards, read again when the screen comes back to the
 *  front: a card just added on Add card is there. */
function useSavedCards() {
  const focused = useIsFocused();
  return useQuery({ queryKey: ["pay-method"], queryFn: ({ signal }) => readPayMethod(signal), enabled: focused, staleTime: 0 });
}

/** A clock that ticks every second while `on`. */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

/** BID CREDITS (Pato's mockup, 2026-12-09, MESITA-6543): Send a bid, then
 *  the bid itself as it lives (the bonus falling every second, Cancel),
 *  is accepted (who, the credit, when the bonus is ready, See the ticket) or
 *  ends (no place in 15 minutes; nothing charged). The blue is Bid Credits'
 *  everywhere. Behind the `bids` flag: off, the screen says Bids are not
 *  available yet. */
export function BidScreen({ onAddCard, onTicket }: { onAddCard: () => void; onTicket: (bidId: string) => void }) {
  const t = useT();
  const { query, at } = useBids();
  const copy = useErrorCopy(query.error);
  // The bid this screen follows: the one just sent, or the live one.
  const [followId, setFollowId] = useState<string | null>(null);
  const data = query.data;
  // A live bid found on arrival is followed from then on (adjusted during
  // render, never in an effect): once a place accepts it or it ends, it is no
  // longer live, and without this the screen would drop back to Send a bid
  // instead of showing Accepted or Ended.
  const arrivedLive = followId === null && data ? liveBid(data.bids) : null;
  if (arrivedLive) setFollowId(arrivedLive.id);

  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  if (!data) {
    return (
      <View style={[styles.fill, styles.center]}>
        <Text role="body" tone="muted">{t("bids.notAvailable")}</Text>
      </View>
    );
  }
  const followed = (followId ? data.bids.find((b) => b.id === followId) : null) ?? liveBid(data.bids);
  if (followed) {
    return <BidFollow bid={followed} read={data} onAgain={() => setFollowId("")} onTicket={() => onTicket(followed.id)} onAddCard={onAddCard} />;
  }
  return <SendBid read={data} at={at} onSent={(id) => setFollowId(id)} onAddCard={onAddCard} />;
}

// ── Send a bid ──────────────────────────────────────────────────────────────

function SendBid({ read, at, onSent, onAddCard }: { read: BidsRead; at: { lat: number; lng: number } | null; onSent: (id: string) => void; onAddCard: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const rules = read.rules;
  const amounts = rules.amounts_cents.length > 0 ? rules.amounts_cents : [...BID_AMOUNTS];
  const [amount, setAmount] = useState<number>(amounts[1] ?? amounts[0]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [showProfile, setShowProfile] = useState(false);
  const [picking, setPicking] = useState(false);
  // One request id per bid: a retry after a lost answer is the same bid.
  const requestId = useRef(Crypto.randomUUID());
  const method = useSavedCards();
  const lastCard = useQuery({ queryKey: LAST_CARD_KEY, queryFn: readLastCard, staleTime: Infinity });
  const cards = method.data?.cards ?? [];
  const cardId = method.data ? defaultCardId(cards, lastCard.data ?? null) : null;
  const card = cards.find((c) => c.id === cardId) ?? null;
  // A place the server no longer lists drops out of the pick.
  const listed = new Set(read.places.map((p) => p.place_id));
  const pickedIds = [...picked].filter((id) => listed.has(id));
  const names = read.places.filter((p) => picked.has(p.place_id)).map((p) => p.name ?? t("bids.ticket.aPlace"));

  const send = useMutation({
    // The server checks the card with its bank first (MESITA-6760). A bank that
    // wants the guest gets its check here, then the same bid is sent again.
    mutationFn: async () => {
      const once = () => sendBid({ requestId: requestId.current, amountCents: amount, placeIds: pickedIds, cardId: card?.id ?? "", showProfile });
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
  const hours = Math.round(rules.bonus_after_sec / 3600);

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text role="title">{t("bids.title")}</Text>
        <View style={styles.card}>
          <Text role="strong">{t("bids.amount")}</Text>
          <View style={styles.amounts} accessibilityRole="radiogroup">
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
                  <Text role="strong" tone={on ? "onBid" : "ink"}>{moneyLabel(cents, rules.currency)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={[styles.card, styles.bonusCard]}>
          <Text role="strong" tone="bidSoftInk">{t("bids.bonusTitle", { start: wholePct(rules.start_bps) })}</Text>
          <Text role="small" tone="bidSoftInk">
            {t(rules.hold_min > 0 ? "bids.bonusLine" : "bids.bonusLineEnd", {
              count: Math.round(rules.decay_bps_per_min / 100),
              floor: wholePct(rules.floor_bps),
              hold: rules.hold_min,
              minutes: bidMinutes(rules),
            })}{" "}
            {t("bids.waitLine", { count: hours })}
          </Text>
          <Text role="small" tone="bidSoftInk">
            {moneyLabel(amount, rules.currency)} → {moneyLabel(amount + bonusCentsAt(amount, rules.start_bps), rules.currency)} … {moneyLabel(amount + bonusCentsAt(amount, rules.floor_bps), rules.currency)}
          </Text>
        </View>
        <View style={styles.card}>
          <Text role="strong">{t("bids.sendTo")}</Text>
          {pickedIds.length === 0 ? (
            <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={({ pressed }) => [styles.black, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="map-pin" size={16} color={colors.onInk} />
              <Text role="strong" tone="onInk">{t("bids.pickPlaces")}</Text>
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={({ pressed }) => [styles.pickedRow, pressed && pressedStyle]}>
              <View style={styles.grow}>
                <Text role="label">{t("bids.placeCount", { count: pickedIds.length })}</Text>
                <Text role="small" tone="muted" numberOfLines={2}>{names.join(", ")}</Text>
              </View>
              <Text role="label" tone="bid">{t("bids.changePlaces")}</Text>
            </Pressable>
          )}
          {enough ? null : <Text role="small" tone="muted">{t("bids.pick.min", { count: rules.min_places })}</Text>}
        </View>
        <View style={[styles.card, styles.switchRow]}>
          <View style={styles.grow}>
            <Text role="strong">{t("bids.showProfile")}</Text>
            <Text role="small" tone="muted">{t("bids.showProfileLine")}</Text>
          </View>
          <Switch on={showProfile} onPress={() => setShowProfile((v) => !v)} label={t("bids.showProfile")} />
        </View>
        {method.isSuccess && !card ? (
          <View style={styles.card}>
            <Text role="small" tone="muted">{t("bids.noCard")}</Text>
            <Pressable accessibilityRole="button" onPress={onAddCard} style={({ pressed }) => [styles.black, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="plus" size={16} color={colors.onInk} />
              <Text role="strong" tone="onInk">{t("bids.addCard")}</Text>
            </Pressable>
          </View>
        ) : null}
        {card ? <Text role="small" tone="muted" style={styles.center}>{t("bids.payWith", { card: cardTitle(card) })}</Text> : null}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.sm }]}>
        {/* Grey until enough places are picked (the mockup; MESITA-6646). */}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready, busy: send.isPending }}
          disabled={!ready}
          onPress={() => send.mutate()}
          style={({ pressed }) => [styles.send, ready ? styles.sendOn : styles.sendOff, pressed && pressedStyle]}
        >
          <Text role="strong" tone={ready ? "onBid" : "muted"}>{t("bids.send")}</Text>
        </Pressable>
      </View>
      <PickPlacesSheet
        open={picking}
        places={read.places}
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

// ── The bid as it lives and ends ────────────────────────────────────────────

function BidFollow({ bid, read, onAgain, onTicket, onAddCard }: { bid: Bid; read: BidsRead; onAgain: () => void; onTicket: () => void; onAddCard: () => void }) {
  if (bid.status === "live") return <LiveBid bid={bid} read={read} onAddCard={onAddCard} />;
  if (bid.status === "paid_bonus_pending" || bid.status === "completed") return <AcceptedBid bid={bid} read={read} onTicket={onTicket} />;
  return <EndedBid bid={bid} rules={read.rules} onAgain={onAgain} />;
}

function placeName(read: BidsRead, id: string | null | undefined, fallback: string): string {
  return (id ? read.names[id]?.name : null) ?? read.places.find((p) => p.place_id === id)?.name ?? fallback;
}

function LiveBid({ bid, read, onAddCard }: { bid: Bid; read: BidsRead; onAddCard: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const now = useNow(true);
  const bps = bonusBpsAt(bid, read.readAt, now);
  const left = Math.floor(secondsLeftAt(bid, read.readAt, now));
  const credit = bid.amount_cents + bonusCentsAt(bid.amount_cents, bps);
  const hours = Math.round(read.rules.bonus_after_sec / 3600);
  // The card a place's Accept will charge, and the sheet that changes it
  // while the bid stays live (MESITA-6762).
  const method = useSavedCards();
  const cards = method.data?.cards ?? [];
  const card = cards.find((c) => c.id === bid.card_pm_id) ?? null;
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState(false);
  const cancel = useMutation({
    mutationFn: () => cancelBid(bid.id),
    onSuccess: () => toast(t("bids.live.cancelled")),
    onError: (err) => toast(t(BID_REFUSAL[err instanceof EdgeError ? err.code : ""] ?? "bids.refusal.failed")),
    onSettled: () => void client.invalidateQueries({ queryKey: BIDS_KEY }),
  });
  const ask = () =>
    Alert.alert(t("bids.live.cancelAsk"), t("bids.live.cancelBody"), [
      { text: t("bids.live.keep"), style: "cancel" },
      { text: t("bids.live.cancel"), style: "destructive", onPress: () => cancel.mutate() },
    ]);
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.titleRow}>
          <Text role="title" style={styles.grow}>{t("bids.live.title")}</Text>
          <StatusBox status={catalogStatus("bid", "live")} />
        </View>
        <View style={[styles.card, styles.liveCard]} accessibilityLiveRegion="polite">
          <Text role="small" tone="onBid">{t("bids.live.bonusNow")}</Text>
          <Text role="heading" tone="onBid" style={text["4xl"]}>{pctLabel(bps)}</Text>
          <Text role="small" tone="onBid">{t("bids.live.creditNow", { credit: moneyLabel(credit, bid.currency) })}</Text>
          <View style={styles.liveClock}>
            <Icon strokeWidth={2.25} name="clock" size={14} color={colors.onBid} />
            <Text role="label" tone="onBid">{clockLabel(left)} · {t("bids.live.minutesLeft", { count: Math.ceil(left / 60) })}</Text>
          </View>
        </View>
        <Lines
          rows={[
            { label: t("bids.live.youPay"), value: moneyLabel(bid.amount_cents, bid.currency) },
            { label: t("bids.live.sentTo"), value: bid.place_ids.map((id) => placeName(read, id, t("bids.ticket.aPlace"))).join(", ") },
            { label: t("bids.live.bonusLands"), value: t("bids.live.bonusLandsValue", { count: hours }) },
          ]}
        />
        {bid.card_pm_id && method.isSuccess ? (
          <View style={[styles.card, styles.switchRow]}>
            <Icon strokeWidth={2.25} name="card" size={20} />
            <View style={styles.grow} accessibilityLiveRegion="polite">
              <Text role="label">{card ? cardTitle(card) : t("bids.card.saved")}</Text>
              <Text role="small" tone="muted">{t(changed ? "bids.card.changed" : "bids.card.chargedOnly")}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t("bids.card.title")} onPress={() => setChanging(true)} style={({ pressed }) => [styles.change, pressed && pressedStyle]}>
              <Text role="label">{t("bids.card.change")}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.sm }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: cancel.isPending }}
          disabled={cancel.isPending}
          onPress={ask}
          style={({ pressed }) => [styles.send, styles.grey, pressed && pressedStyle, cancel.isPending && { opacity: disabledOpacity }]}
        >
          <Text role="strong">{t("bids.live.cancel")}</Text>
        </Pressable>
      </View>
      {changing ? (
        <ChangeCardSheet
          bid={bid}
          cards={cards}
          onAddCard={() => {
            setChanging(false);
            onAddCard();
          }}
          onChanged={(cardId) => {
            // The new card shows at once, before the next read.
            client.setQueriesData<BidsRead | null>({ queryKey: BIDS_KEY }, (prev) =>
              prev ? { ...prev, bids: prev.bids.map((b) => (b.id === bid.id ? { ...b, card_pm_id: cardId } : b)) } : prev,
            );
            setChanged(true);
            setChanging(false);
            void client.invalidateQueries({ queryKey: BIDS_KEY });
          }}
          onClose={() => setChanging(false)}
        />
      ) : null}
    </View>
  );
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
        <View style={[styles.card, styles.liveCard]}>
          <Text role="small" tone="onBid">{t("bids.accepted.credit")}</Text>
          <Text role="heading" tone="onBid" style={text["4xl"]}>{moneyLabel(bid.credit_cents, bid.currency)}</Text>
          <Text role="small" tone="onBid">
            {bid.status === "completed" || !bid.bonus_available_at ? t("bids.accepted.bonusLanded") : t("bids.accepted.bonusReady", { time: timeOfDay(bid.bonus_available_at) })}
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
          <Text role="strong" tone="onBid">{t("bids.ended.again")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Label and value rows in one white card. */
export function Lines({ rows }: { rows: { label: string; value: string }[] }) {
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
  grow: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  amounts: { flexDirection: "row", gap: space.sm },
  amount: { flex: 1, height: 52, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.paper },
  amountOn: { backgroundColor: colors.bid, borderColor: colors.bid },
  bonusCard: { backgroundColor: colors.bidSoft, borderColor: colors.bidSoft },
  black: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, height: 48, borderRadius: radius.xl, backgroundColor: colors.ink },
  pickedRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  foot: { paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  send: { height: 52, borderRadius: radius.xl, alignItems: "center", justifyContent: "center" },
  sendOn: { backgroundColor: colors.bid },
  sendOff: { backgroundColor: colors.fill },
  grey: { backgroundColor: colors.fill },
  change: { height: 44, paddingHorizontal: space.lg, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  liveCard: { backgroundColor: colors.bid, borderColor: colors.bid, alignItems: "flex-start" },
  liveClock: { flexDirection: "row", alignItems: "center", gap: space.xs, marginTop: space.xs },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.md, paddingVertical: space.xs },
  lineRule: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm },
  lineValue: { flex: 1, textAlign: "right" },
});
