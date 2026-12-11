import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useKeepAwake } from "expo-keep-awake";
import { useNavigation, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, findNodeHandle, Pressable, StyleSheet, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Sheet } from "@/components/sheet";
import { StatusBox, type TicketStatus } from "@/components/status-box";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { WALLET_KEY } from "@/features/wallet";
import { EdgeError } from "@/lib/edge";
import { useLiveBill } from "@/lib/realtime";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, radius, space } from "@/theme";

import { answerBill, awayPayBill, listPayPlaces, payBillByCard, payCard, readPayCode, type PayCode, type PayCodeRead } from "../api";
import { runBankCheck } from "../bank-check";
import { billCardCharge, billCardGone, billCardNext, billCardRefusalKey } from "../bill-card";
import { cardShort } from "../method";
import { dropKeptCode, readKeptCode, writeKeptCode } from "../kept-code";
import { hasCredits, type PayPlace } from "../places";
import { PlacePhoto } from "./photo";
import { payLabel } from "../bill-offer";
import { useBillOffer } from "./bill-box";
import { awayCountdown, canCancel, clockSkew, codePhase, connectionLine, endedSentence, hidePayable, isEnded, isLive, ticketClock, TICKET_MINUTES, type GuestBill } from "../visit";
import i18n from "@/lib/i18n/config";

// TEN MINUTES (MESITA-5236), the web's PayCodeScreen: every ticket step (open,
// sent, declined, accepted) shows "9:41 left" from the server's deadline and
// its clock, never the phone's alone; the header ✕ ends the ticket for both
// sides after a confirm. Confirming has no ✕ and no clock. Back only navigates.
const CANCEL_WAIT_MS = 5000;
/** A live bill is read every 5 s (MESITA-5824). Under the grace floor
 *  (config-section-money.test.ts pins it). */
const BILL_READ_MS = 5000;
const CANCEL_FAILED = "pay.code.cancelFailed";
const CONFIRMING_LINE = "pay.code.confirming";
/** A payment stuck past the review cap (MESITA-5274), the web's. */
const CHECKING_LINE = "pay.code.checking";
/** The QR is minted again a minute before it expires, by the server's clock,
 *  and never sooner than this after the last mint (MESITA-5993). */
const REMINT_MIN_MS = 15_000;

export function CodeScreen({
  placeId,
  onClose,
  // A table QR's old /pay/bill/<id> door (MESITA-5400): this bill is
  // followed from the first read, the same as one that just went live.
  initialBillId = null,
}: {
  placeId: string;
  onClose: () => void;
  initialBillId?: string | null;
}) {
  // The waiter scans this screen: it never dims while it is open.
  useKeepAwake();
  const t = useT();
  const locale = useLocale();
  const [read, setRead] = useState<PayCodeRead | null>(null);
  const [kept, setKept] = useState<PayCode | null>(null);
  const [misses, setMisses] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<"accept" | "decline" | "cancel" | "card" | null>(null);
  // MESITA-6656: bills whose card Pay the server refused for good (the place
  // stopped taking cards): they offer only the table.
  const [cardOff, setCardOff] = useState<readonly string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  // "Show my QR" over the waiter's digits, for the change on screen when it
  // was tapped: the next change (digits, a version) brings the bill back.
  const [qrAt, setQrAt] = useState<string | null>(null);
  const [why, setWhy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [armedAt, setArmedAt] = useState(0);
  // The server's clock minus this phone's; no timer before the first read.
  const [skew, setSkew] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [newTicket, setNewTicket] = useState<string | null>(null);
  const cancelSeq = useRef(0);
  const [held, setHeld] = useState<readonly string[]>([]);
  const lastEnded = useRef<string | null>(null);
  const endedHeading = useRef<ComponentRef<typeof View>>(null);
  const following = useRef<string | null>(initialBillId);
  // YOUR CREDITS UNDER THE QR (MESITA-5194): Pay Bill opens with no place.
  // Opened from a place, the same read names its credits over the QR
  // (MESITA-6292, the web's PayCodeScreen `here`).
  const places = useQuery({ queryKey: ["pay-places", null, null], queryFn: ({ signal }) => listPayPlaces(null, signal) });
  const here = placeId ? (places.data?.find((p) => p.place_id === placeId) ?? null) : null;
  const seen = useRef("");
  const alive = useRef(true);
  // Whose QR this phone keeps for no signal (the web's MESITA-6057).
  const owner = useSession().guestId;

  // The re-mint timer reads these, never re-arms on them: the skew moves a
  // little on every read, and a re-arm must not push the deadline forward.
  const skewRef = useRef<number | null>(null);
  const lastMintAt = useRef(0);

  const apply = useCallback((next: PayCodeRead) => {
    const k = clockSkew(next.serverTime, next.readAt);
    if (k !== null) {
      skewRef.current = k;
      setSkew(k);
    }
    setMisses(0);
    setFailed(false);
    if (next.code) {
      setKept(next.code);
      writeKeptCode(owner, next.code);
    }
    const b = next.bill;
    // A live ticket is followed, so when it ends it stays on screen.
    if (isLive(b)) following.current = b.id;
    if (b && (b.state === "accepted" || b.state === "confirming")) setHeld((h) => (h.includes(b.id) ? h : [...h, b.id]));
    if (isLive(b) && lastEnded.current && lastEnded.current !== b.id) {
      lastEnded.current = null;
      setNewTicket(b.id);
    }
    if (isEnded(b)) lastEnded.current = b.id;
    const key = `${b ? `${b.id}:${b.state}:${b.version}:${b.waiterReady}` : ""}:${next.typing ? `${next.typing.step}:${next.typing.billCents}:${next.typing.tipCents}` : ""}`;
    if (key !== seen.current) {
      seen.current = key;
      setArmedAt(Date.now() + 1000);
      if (isEnded(b)) setNote(null);
    }
    setRead(next);
  }, [owner]);

  const refresh = useCallback(async () => {
    try {
      const next = await readPayCode({ billId: following.current ?? undefined });
      if (alive.current) apply(next);
    } catch {
      if (alive.current) setMisses((count) => count + 1);
    }
  }, [apply]);

  const mint = useCallback(async () => {
    lastMintAt.current = Date.now();
    try {
      const next = await readPayCode({ mint: true, placeId, billId: following.current ?? undefined });
      if (alive.current) apply(next);
    } catch {
      if (!alive.current) return;
      // No signal: the last QR still works until it ends, even after a restart.
      const stored = await readKeptCode(owner);
      if (!alive.current) return;
      if (stored) setKept((held) => held ?? stored);
      setFailed(true);
    }
  }, [apply, placeId, owner]);

  useEffect(() => {
    alive.current = true;
    void mint();
    return () => {
      alive.current = false;
    };
  }, [mint]);

  // The re-mint waits by the server's clock (the skew), a minute before the
  // code expires; a code already near or past its end, or a phone clock far
  // off, still waits REMINT_MIN_MS after the last mint, so it never re-mints
  // every second.
  useEffect(() => {
    const code = read?.code ?? kept;
    if (!code) return;
    const expires = Date.parse(code.expiresAt);
    const now = Date.now();
    const due = Number.isFinite(expires) ? expires - (now + (skewRef.current ?? 0)) - 60_000 : 0;
    const floor = lastMintAt.current + REMINT_MIN_MS - now;
    const id = setTimeout(() => void mint(), Math.max(due, floor, 0));
    return () => clearTimeout(id);
  }, [read?.code, kept, mint]);

  // The poll restarts only when what it waits on changes, not on every answer.
  const billLive = isLive(read?.bill ?? null);
  const billKey = read?.bill ? `${read.bill.id}:${read.bill.state}:${read.bill.version}:${read.bill.waiterReady}` : "";
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    // NO FAST LOOP (MESITA-5824), as the web: with a live bill one read every
    // BILL_READ_MS, the guest's heartbeat and the fallback when the bill's
    // topic is not joined (MESITA-5939). The QR waiting for its scan, and an
    // ended ticket waiting for the waiter's next one, every 3 s. One call at a
    // time.
    const wait = () => (billLive ? BILL_READ_MS : 3000);
    const tick = (ms: number) => {
      timer = setTimeout(async () => {
        if (stopped) return;
        if (AppState.currentState === "active") await refresh();
        if (!stopped) tick(wait());
      }, ms);
    };
    tick(1000);
    // A LOCKED PHONE DOES NOT END A CHECKOUT (MESITA-5940): the poll reads
    // only while the app is active, so leaving it with a live bill sends one
    // away read and the server excuses the guest for its lock allowance.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") return void refresh();
      if (billLive && following.current) awayPayBill(following.current);
    });
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, [billLive, billKey, refresh]);

  const bill = read?.bill ?? null;
  const live = isLive(bill);
  const cancellable = canCancel(bill);
  // THE BILL'S TOPIC (MESITA-5939, the web's MESITA-5780): a { version } or a
  // rejoin re-reads; the waiter's digits arrive as a preview, the only way
  // they reach the guest; the waiter gone from it is the amber below. A null
  // topic opens nothing and the timed read carries the screen.
  const liveBill = useLiveBill(live ? bill.topic : null, () => void refresh());
  // WRITE BILL: the waiter's broadcast digits on an open bill, else the read's
  // draft. A preview only: the bill is what the read answers once it is sent.
  const preview = bill?.state === "open" && liveBill.typing ? { ...liveBill.typing, deadlineAt: read?.typing?.deadlineAt ?? null } : (read?.typing ?? null);
  const changeKey = `${bill ? `${bill.id}:${bill.version}` : ""}:${preview ? `${preview.step}:${preview.billCents}:${preview.tipCents}` : ""}`;
  // THE CLOCK STARTS AT THE SCAN (Pato, MESITA-5290): before the code, the
  // scan's clock while a waiter is typing.
  const scanDeadline = !bill && preview?.deadlineAt ? preview.deadlineAt : null;
  const ticket = cancellable && skew !== null
    ? ticketClock(bill.deadlineAt, skew, now, bill.state)
    : scanDeadline && skew !== null ? ticketClock(scanDeadline, skew, now, "open") : null;
  const ending = ticket?.ending === true;
  const endedId = isEnded(bill) ? bill.id : null;

  useEffect(() => {
    if (!live && !scanDeadline) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live, scanDeadline]);
  // At 0 the server decides: read every second until it answers.
  useEffect(() => {
    if (!ending) return;
    const id = setInterval(() => void refresh(), 1000);
    return () => clearInterval(id);
  }, [ending, refresh]);
  // An ended ticket takes the screen reader to what ended it.
  useEffect(() => {
    if (!endedId) return;
    const node = endedHeading.current ? findNodeHandle(endedHeading.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [endedId]);

  // The header ✕ (the web's TicketHeader): on a live ticket it asks, then ends
  // it; confirming has none.
  const navigation = useNavigation();
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: cancellable
        ? () => (
            <Pressable accessibilityRole="button" accessibilityLabel={t("pay.code.cancelLabel")} disabled={cancelling} onPress={() => setCancelOpen(true)} style={[styles.close, cancelling && styles.locked]}>
              <Icon name="x" size={24} strokeWidth={2.25} />
            </Pressable>
          )
        : undefined,
    });
  }, [navigation, cancellable, cancelling, t]);
  const code = read?.code ?? kept;
  const phase = codePhase({
    bill,
    typing: preview,
    showQr,
    hideWriting: qrAt === changeKey,
  });
  const stale = hidePayable(misses);

  // A PAID BILL OPENS ITS RECEIPT (MESITA-5993, the web's PayCodeScreen):
  // once, in place of this screen. The bill's attempt id is its visit id (one
  // row, guestBillView), so the receipt is the visit. Wallet and Tickets read
  // the new visit and its credits.
  const router = useRouter();
  const queries = useQueryClient();
  const receiptId = phase === "paid" ? (bill?.attemptId ?? null) : null;
  const opened = useRef(false);
  const openReceipt = useCallback(
    (id: string) => {
      void queries.invalidateQueries({ queryKey: WALLET_KEY });
      void queries.invalidateQueries({ queryKey: ["tickets"] });
      router.replace({ pathname: "/me/visit", params: { id } });
    },
    [queries, router],
  );
  useEffect(() => {
    if (!receiptId || opened.current) return;
    opened.current = true;
    openReceipt(receiptId);
  }, [receiptId, openReceipt]);

  // PREPAY INSIDE PAY BILL (MESITA-5145): the box sits on the Payment step.
  const offer = useBillOffer({ bill, active: phase === "sent" && !!bill?.quote && !stale, refresh });

  // PAY BILL BY CARD (MESITA-6656): where the place takes it, the guest's
  // default card pays what credit leaves (the rest and the tip). The Prepay
  // box stays; while it processes, the card waits.
  const charge = phase === "sent" && bill && !cardOff.includes(bill.id) ? billCardCharge(bill) : null;
  const savedCard = useQuery({ queryKey: ["pay-card"], queryFn: ({ signal }) => payCard(signal), enabled: charge !== null, staleTime: 30_000 });
  const byCard = charge !== null && bill && savedCard.data && !offer.processing
    ? // English, as the other Pay buttons here ("I paid MX$X", "Use my credits").
      { label: `Pay ${moneyLabel(charge, bill.currency)} with ${cardShort(savedCard.data)}`, cardId: savedCard.data.id }
    : null;

  const payByCard = async () => {
    if (!bill || !byCard || busy) return;
    setBusy("card");
    setShowQr(false);
    setNote(null);
    try {
      const answer = await payBillByCard(bill.id, bill.version, byCard.cardId);
      // The bank's check (3-D Secure) opens over this screen; however it
      // closes, the bill poll says how the payment ended.
      if (billCardNext(answer) === "bank_check" && answer.card) await runBankCheck(answer.card).catch(() => undefined);
      await refresh();
    } catch (error) {
      const code = error instanceof EdgeError ? error.code : null;
      if (billCardGone(code)) setCardOff((ids) => (ids.includes(bill.id) ? ids : [...ids, bill.id]));
      const key = billCardRefusalKey(code);
      setNote(
        key ? i18n.t(key)
          : error instanceof EdgeError && error.status !== null && error.status < 500 && code !== "try_again" ? error.message
          : i18n.t(error instanceof EdgeError && error.status !== null ? "pay.billCard.failed" : "pay.code.noConnection"),
      );
      await refresh();
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const answer = async (action: "accept" | "decline" | "not_mine" | "cancel") => {
    if (!bill || busy) return;
    setBusy(action === "not_mine" ? "decline" : action);
    setShowQr(false);
    setNote(null);
    try {
      await answerBill(bill.id, action, bill.version);
      if (action === "not_mine") {
        following.current = null;
        setRead(null);
        setKept(null);
        dropKeptCode();
        await mint();
      } else await refresh();
    } catch (error) {
      setNote(i18n.t(error instanceof EdgeError && error.status !== null && error.status < 500 ? "pay.code.notThrough" : "pay.code.noConnection"));
      await refresh();
    } finally {
      if (alive.current) {
        setBusy(null);
        setCancelOpen(false);
      }
    }
  };

  // THE GUEST'S ✕: "Cancelling…" until the server answers; nothing in 5 s
  // gives the ✕ back with one line. A late yes still ends it on the next read.
  const cancelTicket = async () => {
    if (!bill || cancelling) return;
    const n = ++cancelSeq.current;
    following.current = bill.id;
    setCancelOpen(false);
    setShowQr(false);
    setCancelling(true);
    setNote(null);
    const late = setTimeout(() => {
      if (!alive.current || cancelSeq.current !== n) return;
      cancelSeq.current++;
      setCancelling(false);
      setNote(i18n.t(CANCEL_FAILED));
    }, CANCEL_WAIT_MS);
    try {
      await answerBill(bill.id, "cancel");
    } catch (error) {
      if (alive.current && cancelSeq.current === n) {
        const code = error instanceof EdgeError ? error.code : null;
        // Paid opens the receipt (the effect on `receiptId`) and ended shows
        // who ended it, both on the read below.
        if (code === "confirming") setNote(i18n.t(CONFIRMING_LINE));
        else if (code !== "paid" && code !== "ended") setNote(error instanceof EdgeError && error.status !== null && error.status < 500 && code !== "try_again" ? error.message : i18n.t(CANCEL_FAILED));
      }
    } finally {
      clearTimeout(late);
    }
    await refresh();
    if (alive.current && cancelSeq.current === n) setCancelling(false);
  };

  // THE COUNTER, ON TOP OF THE STEP BAR (Pato, MESITA-5290), the web's: a grey
  // label before a scan, the live count from it, the outcome once it's over.
  const outcome: TicketStatus | null =
    phase === "confirming" ? { label: "Confirming…", tone: "amber" }
      : phase === "paid" ? { label: "Paid", tone: "green" }
      : phase === "over" ? { label: "Not paid", tone: "grey" }
      : null;
  const counter = outcome ? (
    <StatusBox status={outcome} />
  ) : cancelling ? (
    <Text role="small" tone="muted" accessibilityLiveRegion="polite" style={styles.clock}>Cancelling…</Text>
  ) : ticket ? (
    <Text role="strong" tone={ticket.warn ? "wait" : "ink"} style={styles.clock}>{ticket.text}</Text>
  ) : !bill ? (
    <Text role="small" tone="muted" style={styles.clock}>{TICKET_MINUTES} min to check out</Text>
  ) : null;
  // RECONNECTING (MESITA-5780), the web's amber: the waiter gone from the
  // bill's topic, the server saying the waiter's phone is quiet
  // (`other_quiet`), or this phone's reads failing. It never ends anything:
  // only the server's read does.
  const away = live && (liveBill.waiterAway || bill.otherQuietS !== null || stale);
  const awayLeft = away && read ? awayCountdown(bill.otherQuietS, read.readAt, now) : null;
  const awayBox = away ? (
    <View style={styles.away} accessibilityLiveRegion="polite">
      <Text role="strong" tone="statusAmberInk">{`${t("pay.reconnecting")}${awayLeft ? ` · ${t("pay.closesIn", { time: awayLeft })}` : ""}`}</Text>
    </View>
  ) : null;
  const over = phase === "over" && !!bill && isEnded(bill);
  const stepAt = phase === "paid" ? 4 : phase === "sent" || phase === "accepted" || phase === "confirming" ? 3 : phase === "writing" || phase === "declined" ? 2 : 1;

  return (
    <Screen
      tint={over ? colors.statusRed : undefined}
      footer={
        <Footer phase={phase} bill={bill} busy={busy} stale={stale} armed={now < armedAt} prepay={{ processing: offer.processing, bought: offer.bought }} card={byCard ? { label: byCard.label, onPay: () => void payByCard() } : null} receipt={receiptId ? () => openReceipt(receiptId) : null} onAnswer={(action) => void answer(action)} onQr={() => { setShowQr(true); void mint(); }} onHideQr={() => setShowQr(false)} onWriting={() => setQrAt(changeKey)} onBack={onClose} onClose={onClose} backLabel={t("pay.backToPay")} />
      }
    >
      {/* ONE STRIP AT THE TOP (MESITA-5290): the counter, then the step bar;
          the red Checkout ended screen has neither. */}
      {over ? null : (
        <View style={styles.top}>
          {counter}
          {awayBox}
          <Steps at={stepAt} />
        </View>
      )}
      {stale && !over ? <Text role="small" tone="muted">{connectionLine(bill)}</Text> : null}
      {phase === "writing" && preview ? <Writing typing={preview} currency={bill?.currency ?? "mxn"} /> : null}
      {phase === "qr" && here && (here.available_cents ?? 0) > 0 ? <CreditsHere place={here} /> : null}
      {phase === "qr" ? <Qr code={code} failed={failed && !code} open={bill?.state === "open"} onRetry={() => void mint()} /> : null}
      {phase === "qr" && read?.checkoutLimit && bill?.state !== "open" ? (
        <Text role="body" tone="danger" accessibilityLiveRegion="polite">{t("pay.checkoutLimit")}</Text>
      ) : null}
      {phase === "qr" && placeId === "" ? <YourCredits places={places.data ?? []} /> : null}
      {phase === "declined" && bill ? <Declined bill={bill} /> : null}
      {/* A Prepay still running when the bill window ended stays on screen
          (MESITA-6292, the web's `offerBox.locked` on Checkout ended). */}
      {over && offer.processing ? offer.box : null}
      {over && bill ? <Over bill={bill} back={held.includes(bill.id)} heading={endedHeading} title={t("pay.checkoutEnded")} why={endedSentence(bill, locale)} /> : null}
      {phase === "confirming" || phase === "paid" ? <Text role="title">{phase === "paid" ? "Paid" : "Confirming…"}</Text> : null}
      {phase === "confirming" ? <Text role="small" tone="muted">{t(bill?.checking ? CHECKING_LINE : CONFIRMING_LINE)}</Text> : null}
      {(phase === "sent" || phase === "accepted" || phase === "paid") && bill?.quote && !stale ? (
        <Ticket bill={bill} openedId={placeId} onWhy={() => setWhy(true)} />
      ) : null}
      {phase === "sent" ? offer.box : null}
      {phase === "sent" || phase === "accepted" ? <Handshake you={bill?.state === "accepted"} waiter={bill?.waiterReady === true} /> : null}
      {(phase === "sent" || phase === "accepted") && bill ? <Changed bill={bill} /> : null}
      {phase === "accepted" && !stale ? <Text role="small" tone="muted">{t("pay.code.waitingWaiter")}</Text> : null}
      {phase === "sent" && bill && newTicket === bill.id ? <Text role="strong" accessibilityLiveRegion="polite">{t("pay.code.newTicket")}</Text> : null}
      {phase === "sent" && !stale && byCard && bill?.quote ? (
        <Pressable accessibilityRole="button" disabled={busy !== null || now < armedAt} onPress={() => void answer("accept")} style={styles.notMine}>
          <Text role="small" style={styles.underline}>{busy === "accept" ? "Confirming" : t("pay.billCard.atTable", { amount: moneyLabel(bill.quote.outsideCents, bill.currency) })}</Text>
        </Pressable>
      ) : null}
      {phase === "sent" && !stale ? (
        <View style={styles.answer}>
          <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void answer("not_mine")} style={styles.notMine}>
            <Text role="small">Not my bill</Text>
          </Pressable>
        </View>
      ) : null}
      {note ? <Text role="body" tone="danger">{note}</Text> : null}
      <Why open={why} bill={bill} onClose={() => setWhy(false)} />
      <Cancel open={cancelOpen && cancellable} accepted={bill?.state === "accepted"} busy={cancelling} onKeep={() => setCancelOpen(false)} onCancel={() => void cancelTicket()} />
    </Screen>
  );
}

function Footer({
  phase,
  bill,
  busy,
  stale,
  armed,
  prepay,
  card,
  receipt,
  onAnswer,
  onQr,
  onHideQr,
  onWriting,
  onBack,
  backLabel,
  onClose,
}: {
  phase: string;
  bill: GuestBill | null;
  busy: string | null;
  stale: boolean;
  armed: boolean;
  prepay: { processing: boolean; bought: boolean };
  /** MESITA-6656: Pay by card, when the place takes it; Pay is then the card's. */
  card: { label: string; onPay: () => void } | null;
  receipt: (() => void) | null;
  onAnswer: (action: "accept" | "decline" | "not_mine") => void;
  onQr: () => void;
  onHideQr: () => void;
  onWriting: () => void;
  onBack: () => void;
  backLabel: string;
  onClose: () => void;
}) {
  const t = useT();
  if (phase === "writing") return <Button label="Show my QR" kind="quiet" onPress={onWriting} />;
  if (phase === "qr" && bill?.state === "accepted") return <Button label="Back to the bill" kind="quiet" onPress={onHideQr} />;
  if (phase === "over") return <Button label={backLabel} onPress={onBack} />;
  if (phase === "accepted" && !stale) return <Button label="Show my QR" kind="quiet" onPress={onQr} />;
  // Declined waits for the waiter: the ✕ and the clock are the screen's.
  if (phase === "declined") return null;
  if (phase === "sent" && bill?.quote && !stale) {
    const owed = bill.quote.outsideCents;
    // While a Prepay processes card pay is locked; after one paid the bill,
    // Pay reads what is left (the tip) or Confirm (MESITA-5145).
    const label =
      payLabel({ processing: prepay.processing, bought: prepay.bought, owedCents: owed, currency: bill.currency }) ??
      (owed === 0 ? "Use my credits" : `I paid ${moneyLabel(owed, bill.currency)}`);
    if (card) {
      return (
        <View style={styles.payRow}>
          <Button label={busy === "decline" ? "Declining" : "Decline"} kind="quiet" busy={busy === "decline"} disabled={busy !== null} onPress={() => onAnswer("decline")} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={card.label}
            disabled={busy !== null || armed}
            onPress={card.onPay}
            accessibilityState={{ disabled: busy !== null || armed }}
            style={styles.pay}
          >
            <Text role="label" tone="onPay" numberOfLines={1}>{busy === "card" ? t("pay.billCard.paying") : card.label}</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.payRow}>
        <Button label={busy === "decline" ? "Declining" : "Decline"} kind="quiet" busy={busy === "decline"} disabled={busy !== null} onPress={() => onAnswer("decline")} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={owed === 0 ? t("pay.code.useCreditsLabel", { amount: moneyLabel(bill.quote.creditCents, bill.currency) }) : t("pay.code.paidWaiterLabel", { amount: moneyLabel(owed, bill.currency) })}
          disabled={busy !== null || armed || prepay.processing}
          onPress={() => onAnswer("accept")}
          accessibilityState={{ disabled: busy !== null || armed || prepay.processing }}
          style={[styles.pay, prepay.processing && styles.locked]}
        >
          <Text role="label" tone="onPay">{busy === "accept" ? "Confirming" : label}</Text>
        </Pressable>
      </View>
    );
  }
  if (phase === "paid" && receipt) return <Button label="See receipt" kind="secondary" onPress={receipt} />;
  return <Button label="Close" kind="secondary" onPress={onClose} />;
}

function Writing({ typing, currency }: { typing: { billCents: number; tipCents: number; step: "bill" | "tip" }; currency: string }) {
  const t = useT();
  const words = t(typing.step === "bill" ? "pay.code.writingBill" : "pay.code.writingTip");
  return (
    <View style={styles.center}>
      <Text role="caption" style={styles.live}>Live</Text>
      <Text role="body" tone="muted">{words}</Text>
      <Text role="title">{moneyLabel(typing.billCents + typing.tipCents, currency)}</Text>
      <Text role="small" tone="muted">{t("pay.code.checkNext")}</Text>
    </View>
  );
}

function Qr({ code, failed, open, onRetry }: { code: PayCode | null; failed: boolean; open: boolean; onRetry: () => void }) {
  const t = useT();
  return (
    <View style={styles.center}>
      <Text role="heading">{t("pay.code.showWaiter")}</Text>
      {open ? <Text role="small" tone="muted">{t("pay.code.waitingWaiter")}</Text> : null}
      {code ? (
        <View accessible accessibilityRole="image" accessibilityLabel="Your Mesita QR" style={styles.qr}>
          <QRCode value={code.url} size={240} color={colors.ink} backgroundColor={colors.paper} />
        </View>
      ) : failed ? (
        <Button label="Try again" kind="quiet" onPress={onRetry} />
      ) : (
        <Text role="body" tone="muted">{t("pay.code.loadingQr")}</Text>
      )}
    </View>
  );
}

/** YOUR CREDITS (Pato, 2026-11-29, MESITA-5194, the web's YourCredits):
 *  every place the guest holds credits at, most first. Nothing with none. */
function YourCredits({ places }: { places: PayPlace[] }) {
  const t = useT();
  const held = places.filter(hasCredits).sort((a, b) => (b.available_cents ?? 0) - (a.available_cents ?? 0));
  if (held.length === 0) return null;
  return (
    <View style={styles.credits}>
      <Text role="strong" tone="onInk" style={styles.creditsTitle}>{t("pay.code.yourCredits")}</Text>
      <View style={styles.creditsBox}>
        {held.map((p, i) => (
          <View key={p.place_id} style={[styles.creditRow, i > 0 && styles.creditLine]}>
            <PlacePhoto place={p} />
            <Text role="strong" numberOfLines={1} style={styles.creditName}>{p.name ?? "A Mesita place"}</Text>
            <Text role="strong">{moneyLabel(p.available_cents ?? 0, p.currency ?? "mxn")}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** THE CREDITS HERE (MESITA-6292, the web's `data-pay-code-from`): Pay Bill
 *  opened from a place names it and what the guest holds there. */
function CreditsHere({ place }: { place: PayPlace }) {
  const t = useT();
  return (
    <View style={styles.here}>
      <PlacePhoto place={place} size={40} />
      <View style={styles.creditName}>
        <Text role="strong" numberOfLines={1}>{place.name ?? t("pay.code.aPlace")}</Text>
        <Text role="small" tone="muted" numberOfLines={1}>{t("pay.code.inCredits", { amount: moneyLabel(place.available_cents ?? 0, place.currency ?? "mxn") })}</Text>
      </View>
    </View>
  );
}

/** THE AMOUNT CHANGED (MESITA-6292, the web's handshake `changedLine`): what
 *  the waiter took differs from what is owed now, until the waiter is ready. */
function Changed({ bill }: { bill: GuestBill }) {
  const t = useT();
  const took = bill.tookCents;
  const quote = bill.quote;
  if (took === null || !quote || bill.waiterReady || took === quote.outsideCents) return null;
  return (
    <Text role="strong" tone="wait" accessibilityLiveRegion="polite" style={styles.clock}>
      {t("pay.code.changed", { took: moneyLabel(took, bill.currency), now: moneyLabel(quote.outsideCents, bill.currency) })}
    </Text>
  );
}

/** Declined is live (MESITA-5236): the waiter fixes it and sends it again. */
function Declined({ bill }: { bill: GuestBill }) {
  const t = useT();
  const took = bill.tookCents;
  return (
    <View style={styles.center}>
      <Text role="heading" accessibilityLiveRegion="polite">{t("pay.code.declined")}</Text>
      <Text role="small" tone="muted">
        {took !== null && took > 0 ? t("pay.code.declinedTook", { amount: moneyLabel(took, bill.currency) }) : t("pay.code.declinedBody")}
      </Text>
    </View>
  );
}

/** CHECKOUT ENDED (MESITA-5780), the web's red screen: "Checkout ended" and
 *  the stored reason in the guest's words (every one says nothing was paid),
 *  the credits a hold gave back, the cash or card the waiter recorded. The
 *  page itself is the catalog's red (Screen's tint). */
function Over({ bill, back, heading, title, why }: { bill: GuestBill; back: boolean; heading: RefObject<ComponentRef<typeof View> | null>; title: string; why: string }) {
  const t = useT();
  // A FAILED CHECKOUT, IN FULL (Pato, MESITA-5271).
  const took = bill.tookCents;
  const taken = took !== null && took > 0;
  const fact = (label: string, value: string) => (
    <View style={styles.fact}>
      <Text role="small" tone="statusRedInk">{label}</Text>
      <Text role="strong" tone="statusRedInk">{value}</Text>
    </View>
  );
  return (
    <View style={styles.center}>
      <Icon name="x-circle" size={56} color={colors.statusRedInk} />
      <View ref={heading} accessible accessibilityRole="header">
        <Text role="title" tone="statusRedInk">{title}</Text>
      </View>
      <Text role="body" tone="statusRedInk">{why}</Text>
      <View style={styles.facts}>
        {bill.billCents ? fact(t("pay.code.rowBill"), moneyLabel(bill.billCents + bill.tipCents, bill.currency)) : null}
        {fact(t("pay.code.yourCredits"), back ? t("pay.code.creditsBack") : t("pay.code.creditsUnused"))}
        {fact(t("pay.code.cashOrCard"), taken ? t("pay.code.waiterTook", { amount: moneyLabel(took, bill.currency) }) : t("pay.code.nothingRecorded"))}
      </View>
      {taken ? <Text role="small" tone="statusRedInk">{t("pay.code.askBack")}</Text> : null}
    </View>
  );
}

function Ticket({ bill, openedId, onWhy }: { bill: GuestBill; openedId: string; onWhy: () => void }) {
  const t = useT();
  const quote = bill.quote;
  if (!quote) return null;
  const big = moneyLabel(quote.outsideCents, bill.currency);
  return (
    <View>
      <Text role="strong">{bill.place.name ?? t("pay.code.aPlace")}</Text>
      {bill.place.id && openedId && bill.place.id !== openedId ? <Text role="small" tone="muted">{t("pay.code.otherPlace")}</Text> : null}
      <Text role="title">{t("pay.code.payWaiter")}</Text>
      <View style={styles.amount}>
        <Text role="title" tone="onPay">{big}</Text>
      </View>
      <Button label="Why?" kind="secondary" onPress={onWhy} />
    </View>
  );
}

function Handshake({ you, waiter }: { you: boolean; waiter: boolean }) {
  const t = useT();
  return (
    <View style={styles.handshake}>
      <Text role="strong">{`${t("pay.code.you")} · ${t(you ? "pay.code.ready" : "pay.code.waiting")}`}</Text>
      <Text role="strong">{`${t("pay.code.waiter")} · ${t(waiter ? "pay.code.ready" : "pay.code.waiting")}`}</Text>
    </View>
  );
}

function Why({ open, bill, onClose }: { open: boolean; bill: GuestBill | null; onClose: () => void }) {
  const t = useT();
  const quote = bill?.quote;
  return (
    <Sheet open={open} onClose={onClose}>
      <Text role="title">Why?</Text>
      {bill && quote ? (
        <View style={styles.lines}>
          <Line label={t("pay.code.rowBill")} value={moneyLabel(bill.billCents ?? 0, bill.currency)} />
          {quote.creditCents > 0 ? <Line label={t("pay.code.yourCredits")} value={`−${moneyLabel(quote.creditCents, bill.currency)}`} /> : null}
          {bill.tipCents > 0 ? <Line label={bill.billCents ? t("pay.code.tipPercent", { percent: Math.round((bill.tipCents * 100) / bill.billCents) }) : t("pay.code.rowTip")} value={moneyLabel(bill.tipCents, bill.currency)} /> : null}
          {/* No cashback line: cashback is off in the MVP (MESITA-5145). */}
        </View>
      ) : null}
      <Button label="Close" kind="secondary" onPress={onClose} />
    </Sheet>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text role="body">{label}</Text>
      <Text role="strong">{value}</Text>
    </View>
  );
}

/** The ✕'s confirm (the web's LocalDialog): it ends the ticket for both sides. */
function Cancel({ open, accepted, busy, onKeep, onCancel }: { open: boolean; accepted: boolean; busy: boolean; onKeep: () => void; onCancel: () => void }) {
  const t = useT();
  return (
    <Sheet open={open} onClose={onKeep}>
      <Text role="title">{t("pay.code.cancelTitle")}</Text>
      <Text role="body" tone="muted">{t(accepted ? "pay.code.cancelBodyHeld" : "pay.code.cancelBody")}</Text>
      <Button label="Keep ticket" kind="secondary" onPress={onKeep} />
      <Button label="Cancel ticket" kind="danger" busy={busy} disabled={busy} onPress={onCancel} />
    </Sheet>
  );
}

/** The four steps (the web's StepStrip): QR · Bill · Payment · Receipt, read
 *  in the guest's language and spoken in it (MESITA-5954); "QR" stays. */
const STEP_KEYS = ["QR", "pay.strip.bill", "pay.strip.payment", "pay.strip.receipt"] as const;
function Steps({ at }: { at: number }) {
  const t = useT();
  const steps = STEP_KEYS.map((key) => (key === "QR" ? key : t(key)));
  return (
    <View style={styles.steps} accessible accessibilityRole="progressbar" accessibilityLabel={t("pay.strip.stepOf", { n: at, count: String(steps.length), name: steps[at - 1] })}>
      {steps.map((name, i) => (
        <View key={name} style={styles.step}>
          <View style={[styles.stepBar, i < at ? styles.stepOn : null]} />
          <Text role="caption" tone={i + 1 === at ? "ink" : "muted"} numberOfLines={1}>{`${i + 1} ${name}`}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: "center", gap: space.sm, paddingBottom: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  steps: { flexDirection: "row", gap: 6, alignSelf: "stretch" },
  step: { flex: 1, gap: 6 },
  stepBar: { height: 4, borderRadius: 2, backgroundColor: colors.border },
  stepOn: { backgroundColor: colors.ink },
  credits: { backgroundColor: colors.ink, borderRadius: radius.xl, padding: space.xs },
  creditsTitle: { paddingHorizontal: space.sm, paddingVertical: space.sm },
  creditsBox: { backgroundColor: colors.paper, borderRadius: radius.lg },
  creditRow: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md },
  creditLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  creditName: { flex: 1 },
  here: { flexDirection: "row", alignItems: "center", gap: space.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, paddingHorizontal: space.md, paddingVertical: space.sm },
  center: { gap: space.sm, alignItems: "center" },
  live: { backgroundColor: colors.payLow, overflow: "hidden", borderRadius: radius.panel, paddingHorizontal: space.md, paddingVertical: space.xs },
  qr: { marginTop: space.lg, backgroundColor: colors.paper, padding: space.md },
  amount: { marginVertical: space.md, borderRadius: radius["2xl"], backgroundColor: colors.pay, padding: space.lg, alignItems: "center" },
  handshake: { flexDirection: "row", justifyContent: "space-between", borderWidth: 1, borderColor: colors.border, borderRadius: radius["2xl"], padding: space.md },
  row: { gap: space.sm },
  facts: { alignSelf: "stretch", gap: space.sm },
  fact: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm },
  payRow: { gap: space.sm },
  pay: { minHeight: 48, borderRadius: radius["2xl"], backgroundColor: colors.pay, alignItems: "center", justifyContent: "center" },
  locked: { opacity: disabledOpacity },
  answer: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  notMine: { minHeight: 44, justifyContent: "center" },
  underline: { textDecorationLine: "underline" },
  clock: { textAlign: "center" },
  away: { alignSelf: "stretch", alignItems: "center", backgroundColor: colors.statusAmber, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.lg },
  lines: { gap: space.sm },
  line: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
});
