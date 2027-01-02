import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Redirect, useNavigation } from "expo-router";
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
import { BUY_CREDITS, features } from "@/lib/app-features";
import { clock } from "@/lib/clock";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { catalogStatus } from "@/lib/ticket-status";
import { toast } from "@/lib/toast";
import { colors, disabledOpacity, pressedStyle, radius, space, tileHeight } from "@/theme";

import { runCardCheck } from "../bank-check";
import { acceptedInMinutes, BID_REFUSAL, BIDS_KEY, bidAgain, bidBonus, bidCurrencyFor, bidSizeKey, bonusHours, canPick, cardActionOf, everyPlacePassed, keepPickable, liveBid, offerBonusCents, offerFor, seedPlaces, seedSize, sendBid, sizesFor, wholePct, type Bid, type BidAgain, type BidSize, type BidsRead } from "../bids";
import { defaultCardId, LAST_CARD_KEY, readLastCard } from "../last-card";
import { cardDots } from "../method";
import { useBids, useSavedCards } from "../use-bids";
import { LiveBid } from "./bid-live";
import { BidOfferCard, bidPlaceLabel, BidPlaceRows, BidsOff } from "./bid-pieces";
import { PickCardSheet } from "./change-card-sheet";
import { PickPlacesSheet } from "./pick-places-sheet";

/** What the bid screens open. */
type BidDoors = {
  onAddCard: () => void;
  onHow: () => void;
  onTicket: (bidId: string) => void;
  /** The bill at the place that accepted. */
  onPayBill: (placeId: string) => void;
  /** Buy Credits, when no place accepted. */
  onBuy: () => void;
};

/** BID CREDITS (MESITA-6543; the fixed bid, MESITA-7662): Send a bid, then
 *  the bid itself as it waits (the time the places have left, what each
 *  said, Cancel), is accepted (who, what was paid, the credits, the bonus,
 *  Pay Bill there) or ends (no place accepted; nothing charged; Send to more
 *  places or Buy Credits). The blue is Bid Credits' everywhere. Behind the
 *  `bids` flag: off, the screen says Bids are not available yet. `placeId`:
 *  the place whose Buy Credits page opened it (MESITA-7775); Send a bid
 *  starts with it picked, where it can take a bid now. */
export function BidScreen(props: BidScreenProps) {
  // Bid Credits is off (MESITA-8235): an old link opens Buy Credits.
  return features.bids ? <BidOpen {...props} /> : <Redirect href={BUY_CREDITS} />;
}

type BidScreenProps = { againId?: string; placeId?: string } & BidDoors;

function BidOpen({ againId, placeId, onAddCard, onHow, onTicket, onPayBill, onBuy }: BidScreenProps) {
  const t = useT();
  const { query, at } = useBids();
  const copy = useErrorCopy(query.error);
  // The bid this screen follows: the one just sent, or the live one.
  const [followId, setFollowId] = useState<string | null>(null);
  const data = query.data;
  // Send to more places (MESITA-6770): an expired or failed bid's size and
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
  const title = !followed
    ? t("pay.label.bidCredits")
    : followed.status === "live"
      ? t("bids.live.title")
      : followed.status === "paid_bonus_pending" || followed.status === "completed"
        ? t("bids.accepted.header")
        : t("bids.ended.header");
  useLayoutEffect(() => {
    navigation.setOptions({ title });
  }, [navigation, title]);

  if (query.isPending) return <PageLoading />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  if (!data) return <BidsOff />;
  if (followed) {
    const onAgain = () => {
      setAgain(bidAgain(followed, data));
      setFollowId("");
    };
    if (followed.status === "live") return <LiveBid bid={followed} read={data} onAddCard={onAddCard} />;
    if (followed.status === "paid_bonus_pending" || followed.status === "completed") return <AcceptedBid bid={followed} read={data} onTicket={() => onTicket(followed.id)} onPayBill={onPayBill} />;
    return <EndedBid bid={followed} read={data} onAgain={onAgain} onBuy={onBuy} />;
  }
  // Keyed by the seed, so each Send to more places starts from its own bid.
  return <SendBid key={again?.bidId ?? "new"} read={data} at={at} again={again} placeId={placeId} onSent={(id) => setFollowId(id)} onAddCard={onAddCard} onHow={onHow} />;
}

// ── Send a bid ──────────────────────────────────────────────────────────────

function SendBid({ read, at, again, placeId, onSent, onAddCard, onHow }: { read: BidsRead; at: { lat: number; lng: number } | null; again: BidAgain | null; placeId?: string; onSent: (id: string) => void; onAddCard: () => void; onHow: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const rules = read.rules;
  // Send to more places keeps the old bid's places; else the place that
  // opened the screen is picked, the others the guest adds (seedPlaces).
  const [picked, setPicked] = useState<Set<string>>(() => new Set(again?.placeIds ?? seedPlaces(placeId, read.places)));
  // MESITA-6773: one currency per bid, its places'. Picked places decide it,
  // else the nearest place's; Pick places lists only places in it, and the
  // sizes are its own.
  const currency = bidCurrencyFor(read.places, picked);
  // MESITA-7662: Small Bid or Big Bid, each at the server's price and bonus.
  const sizes = sizesFor(rules, currency);
  const [chosenSize, setSize] = useState<BidSize | null>(() => again?.size ?? seedSize(placeId, read.places, sizes));
  const offer = offerFor(sizes, chosenSize);
  // How many picked places a change of size left out: they have no bids
  // left for the new one.
  const [sizeDropped, setSizeDropped] = useState(0);
  const [showProfile, setShowProfile] = useState(false);
  // Send to more places opens the places at once, the old ones picked.
  const [picking, setPicking] = useState(again?.more ?? false);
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
  // A place the server no longer lists, in another currency, or with no
  // bids left for the size drops out of the pick.
  const inCurrency = read.places.filter((p) => p.currency === currency);
  const pickedPlaces = inCurrency.filter((p) => picked.has(p.place_id) && (!offer || canPick(p, offer.key)));
  const pickedIds = pickedPlaces.map((p) => p.place_id);
  const names = pickedPlaces.map((p) => p.name ?? t("bids.ticket.aPlace"));
  const pickSize = (key: BidSize) => {
    setSize(key);
    const { kept, dropped } = keepPickable(new Set(pickedIds), inCurrency, key);
    if (dropped > 0) setPicked(kept);
    setSizeDropped(dropped);
  };

  const send = useMutation({
    // The server checks the card with its bank first (MESITA-6760). A bank that
    // wants the guest gets its check here, then the same bid is sent again.
    mutationFn: async () => {
      const once = () => sendBid({ requestId: requestId.current, amountCents: offer?.amountCents ?? 0, currency, placeIds: pickedIds, cardId: card?.id ?? "", showProfile });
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
      // A place ran out of bids since the read: the next read says which.
      if (code === "place_unavailable") void client.invalidateQueries({ queryKey: BIDS_KEY });
      // A refused bid is not sent: the next press is a new one.
      if (err instanceof EdgeError && err.kind === "refusal") requestId.current = Crypto.randomUUID();
      toast(t(BID_REFUSAL[code] ?? "bids.refusal.failed"));
    },
  });
  // A bid is a race: it goes to at least min_places places (MESITA-6646).
  const enough = pickedIds.length >= rules.min_places;
  const ready = offer !== null && enough && card !== null && !send.isPending;
  const sendTo = pickedIds.length === 0 ? t("bids.pick.title") : enough ? names.join(", ") : t("bids.placeCount", { count: pickedIds.length });

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        {offer ? (
          <BidOfferCard size={offer.key} amountCents={offer.amountCents} bonusCents={offerBonusCents(offer)} bonusBps={offer.bonusBps} currency={currency} hours={bonusHours(rules)}>
            {sizes.length > 1 ? (
              <View style={styles.sizes} accessibilityRole="radiogroup" accessibilityLabel={t("bids.size.pick")}>
                {sizes.map((s) => {
                  const on = s.key === offer.key;
                  return (
                    <Pressable
                      key={s.key}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`${t(`bids.size.${s.key}`)}, ${moneyLabel(s.amountCents, currency)}`}
                      onPress={() => pickSize(s.key)}
                      style={({ pressed }) => [styles.size, on && styles.sizeOn, pressed && pressedStyle]}
                    >
                      <Text role="payLine" tone="onBid" numberOfLines={1} adjustsFontSizeToFit>{t(`bids.size.${s.key}`)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </BidOfferCard>
        ) : null}
        <View style={styles.rows}>
          <Row icon="map-pin" title={t("bids.sendToLeast", { count: rules.min_places })} line={sendTo} onPress={() => setPicking(true)} />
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
        {sizeDropped > 0 ? <Text role="small" tone="muted" style={styles.center} accessibilityLiveRegion="polite">{t("bids.sizeDropped", { count: sizeDropped })}</Text> : null}
        <View style={styles.how}>
          <Text role="small" tone="muted" style={styles.center}>{`${t("bids.firstGets")}\n${t("bids.placesHave", { count: rules.life_min })}`}</Text>
          <Pressable accessibilityRole="button" onPress={onHow} style={({ pressed }) => [styles.howPill, pressed && pressedStyle]}>
            <Icon strokeWidth={2.5} name="help-circle" size={18} color={colors.bidDeep} />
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
        {offer ? <Text role="caption" tone="muted" style={styles.center}>{t("bids.onlyWhen", { amount: moneyLabel(offer.amountCents, currency) })}</Text> : null}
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
        open={picking && !choosing}
        places={inCurrency}
        picked={new Set(pickedIds)}
        size={offer?.key ?? "small"}
        min={rules.min_places}
        max={rules.max_places}
        at={at}
        onToggle={(id) => {
          setSizeDropped(0);
          setPicked(() => {
            const next = new Set(pickedIds);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          });
        }}
        onSet={(ids) => {
          setSizeDropped(0);
          setPicked(new Set(ids));
        }}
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

// ── The bid once a place accepted, or once it ended ─────────────────────────

/** The round mark over an ended bid's title: blue with a tick once a place
 *  accepted, grey with a cross when none did. */
function Mark({ won }: { won: boolean }) {
  return (
    <View style={[styles.mark, won && styles.markWon]}>
      <Icon strokeWidth={2.5} name={won ? "check" : "x"} size={32} color={won ? colors.onBid : colors.muted} />
    </View>
  );
}

function AcceptedBid({ bid, read, onTicket, onPayBill }: { bid: Bid; read: BidsRead; onTicket: () => void; onPayBill: (placeId: string) => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const method = useSavedCards(!!bid.card_pm_id);
  const card = method.data?.cards.find((c) => c.id === bid.card_pm_id) ?? null;
  const place = bidPlaceLabel(read, bid.accepted_place_id, t("bids.ticket.aPlace"));
  const placeId = bid.accepted_place_id ?? null;
  const money = (cents: number) => moneyLabel(cents, bid.currency);
  const size = bidSizeKey(bid);
  const what = t("bids.accepted.what", { size: size ? t(`bids.size.${size}`) : t("pay.label.bid"), pct: wholePct(bid.bonus_bps) });
  const minutes = acceptedInMinutes(bid);
  const bonus = bidBonus(bid);
  const landed = bid.status === "completed" || !bid.bonus_available_at;
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <Mark won />
        <View style={styles.head}>
          <Text role="title" style={styles.center}>{t("bids.accepted.title", { place })}</Text>
          <Text role="small" tone="muted" style={styles.center}>{minutes === null ? what : `${t("bids.accepted.inMinutes", { count: minutes })} · ${what}`}</Text>
          {bid.status ? <StatusBox status={catalogStatus("bid", bid.status)} /> : null}
        </View>
        <Lines
          rows={[
            { label: t("bids.accepted.paid"), value: money(bid.amount_cents) },
            { label: t("bids.accepted.creditsNow"), value: money(bid.amount_cents) },
            { label: landed ? t("bids.accepted.bonus") : t("bids.accepted.bonusReady", { time: clock(bid.bonus_available_at) }), value: money(bonus) },
            ...(card ? [{ label: t("pay.method.title"), value: cardDots(card) }] : []),
          ]}
        />
        <BidPlaceRows bid={bid} read={read} />
        <Pressable accessibilityRole="button" onPress={onTicket} style={({ pressed }) => [styles.link, pressed && pressedStyle]}>
          <Text role="payLine" tone="bidDeep">{t("bids.accepted.seeTicket")}</Text>
        </Pressable>
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.md }]}>
        {placeId ? (
          <Pressable accessibilityRole="button" onPress={() => onPayBill(placeId)} style={({ pressed }) => [styles.send, styles.black, pressed && pressedStyle]}>
            <Text role="payLine" tone="onInk" numberOfLines={1}>{t("bids.accepted.payBillAt", { place })}</Text>
          </Pressable>
        ) : null}
        <Text role="caption" tone="muted" style={styles.center}>{t("bids.accepted.only", { amount: money(bid.credit_cents > 0 ? bid.credit_cents : bid.amount_cents + bonus), place })}</Text>
      </View>
    </View>
  );
}

function EndedBid({ bid, read, onAgain, onBuy }: { bid: Bid; read: BidsRead; onAgain: () => void; onBuy: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const expired = bid.status === "expired";
  const [title, line] =
    bid.status === "cancelled"
      ? [t("bids.ended.cancelledTitle"), t("bids.ended.cancelledLine")]
      : bid.status === "refunded"
        ? [t("bids.ended.refundedTitle"), t("bids.ended.refundedLine")]
        : bid.status === "disputed"
          ? [t("bids.ended.disputedTitle"), t("bids.ended.disputedLine")]
          : bid.status === "failed"
            ? [t("bids.ended.failedTitle"), t("bids.ended.failedLine")]
            : [t("bids.ended.title"), everyPlacePassed(bid) ? t("bids.ended.passed") : t("bids.ended.ranOut", { count: read.rules.life_min })];
  // A bid no place won shows what each place said.
  const answers = expired || bid.status === "failed" || bid.status === "cancelled";
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <Mark won={false} />
        <View style={styles.head}>
          <Text role="title" style={styles.center}>{title}</Text>
          <Text role="small" tone="muted" style={styles.center}>{line}</Text>
          {bid.status ? <StatusBox status={catalogStatus("bid", bid.status)} /> : null}
        </View>
        {answers ? <BidPlaceRows bid={bid} read={read} /> : null}
        {expired ? <Text role="small" tone="muted" style={styles.center}>{t("bids.ended.next")}</Text> : null}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.md }]}>
        <Pressable accessibilityRole="button" onPress={onAgain} style={({ pressed }) => [styles.send, styles.black, pressed && pressedStyle]}>
          <Text role="payLine" tone="onInk">{t(expired ? "bids.ended.more" : bid.status === "failed" ? "bids.ended.sendAgain" : "bids.ended.again")}</Text>
        </Pressable>
        {expired ? (
          <>
            <Pressable accessibilityRole="button" onPress={onBuy} style={({ pressed }) => [styles.send, styles.buy, pressed && pressedStyle]}>
              <Text role="payLine" tone="onPrepay">{t("app.label.buyCredits")}</Text>
            </Pressable>
            <Text role="caption" tone="muted" style={styles.center}>{t("bids.ended.notCharged")}</Text>
          </>
        ) : null}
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
  // The two sizes, under the blue card's words: the picked one black.
  sizes: { flexDirection: "row", gap: space.sm },
  size: { flex: 1, height: tileHeight, paddingHorizontal: space.xs, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.onBidWash },
  sizeOn: { backgroundColor: colors.payBill },
  rows: { borderRadius: radius.md, backgroundColor: colors.paper },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.xs },
  rowRule: { borderTopWidth: 1, borderTopColor: colors.fill },
  how: { alignItems: "center", gap: space.md, paddingTop: space.xs },
  howPill: { height: tileHeight, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.xl, borderRadius: radius.full, backgroundColor: colors.onBidSoft },
  foot: { gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  send: { height: tileHeight, borderRadius: radius.full, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  sendOn: { backgroundColor: colors.bid },
  black: { backgroundColor: colors.payBill },
  buy: { backgroundColor: colors.prepay },
  // The bid once it is accepted or over.
  mark: { alignSelf: "center", width: 72, height: 72, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  markWon: { backgroundColor: colors.bid },
  head: { alignItems: "center", gap: space.xs },
  link: { alignSelf: "center", height: tileHeight, justifyContent: "center", paddingHorizontal: space.xl, borderRadius: radius.full, backgroundColor: colors.onBidSoft },
  card: { backgroundColor: colors.paper, borderRadius: radius.md, padding: space.lg, gap: space.sm },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.md, paddingVertical: space.xs },
  lineRule: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm },
  lineValue: { flex: 1, textAlign: "right" },
});
