import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useKeepAwake } from "expo-keep-awake";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useReducer, useRef, useState } from "react";
import { AccessibilityInfo, AppState, findNodeHandle, Share, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { Screen } from "@/components/screen";
import { Sheet } from "@/components/sheet";
import { TaskFoot, type FootButton } from "@/components/task-foot";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { useCapabilities, useSession } from "@/features/auth";
import { WALLET_KEY } from "@/features/wallet";
import { EdgeError } from "@/lib/edge";
import { report } from "@/lib/report";
import { useLiveBill } from "@/lib/realtime";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors } from "@/theme";

import { answerBill, awayPayBill, listPayPlaces, payBillByCard, readPayCode, type PayCode, type PayCodeRead } from "../api";
import { runBankCheck } from "../bank-check";
import { billCardCharge } from "../bill-card";
import { addedCards, creditsOffBill, payCardBill, sentCardPays, type CardPay } from "../card-charge";
import { cardDots } from "../method";
import { cardFor, emptyPay, LOST_ASK_MS, payChoice, payMemory, pickToKeep } from "../pay-choice";
import { idleReadEvery, readOrder } from "../read-order";
import { useBillCards } from "../use-bill-cards";
import { useBillOffer } from "../use-bill-offer";
import { dropKeptCode, readKeptCode, writeKeptCode } from "../kept-code";
import { billNotice } from "../bill-notice";
import { BillLines, EndedPage, FootLine, HowToPay, Links, Notice, PaidPage, QrBox, receiptText, Stage, YourCredits } from "./bill-pieces";
import { PickCardSheet } from "./change-card-sheet";
import { PrepayLine } from "./prepay-line";
import { awayCountdown, canCancel, clockSkew, codePhase, connectionLine, endedSentence, hidePayable, isEnded, isLive, maybePaidAtTable, quoteWith, ranOut, ticketClock } from "../visit";
import i18n from "@/lib/i18n/config";

// TEN MINUTES (MESITA-5236), the deleted web guest app's PayCodeScreen: every ticket step (open,
// sent, declined, accepted) shows "9:41 left" from the server's deadline and
// its clock, never the phone's alone; the header's Cancel ends the ticket for both
// sides after a confirm. Back only navigates.
//
// THE GUEST PAYS FIRST (Pato, MESITA-7096). Five steps, always five segments:
// QR, Amount, Method, Cash pay, Receipt. A card, or credits that cover it all,
// go from Method to the Receipt and nobody else taps. Cash goes through Cash
// pay: the guest pays at the table and taps "I paid" (that is the accept), and
// only then can the waiter tap "I received". The waiter's "Not yet" brings the
// guest back to Cash pay.
const CANCEL_WAIT_MS = 5000;
/** A live bill is read every 5 s (MESITA-5824). Under the grace floor
 *  (config-section-money.test.ts pins it). */
const BILL_READ_MS = 5000;
/** Confirming for longer than this says it is slow. */
const SLOW_MS = 20_000;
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
  const t = useT();
  const locale = useLocale();
  // MESITA-7724: Payments off, a bill already open goes on to its end; no new QR.
  const paymentsOn = useCapabilities().payments;
  const [read, setRead] = useState<PayCodeRead | null>(null);
  const [kept, setKept] = useState<PayCode | null>(null);
  const [misses, setMisses] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<"accept" | "decline" | "cancel" | "card" | "other_way" | null>(null);
  // HOW THIS BILL IS PAID (MESITA-6785): the pick, the last refusal and a
  // payment with no answer yet, for the bill on screen (pay-choice.ts).
  const [memory, remember] = useReducer(payMemory, "", emptyPay);
  // The bank's check was left open: the page offers to go on with it.
  const [bankOpen, setBankOpen] = useState<string | null>(null);
  const [order] = useState(readOrder);
  const [note, setNote] = useState<string | null>(null);
  // "Use my credits", and where the guest stands in paying at the table, each
  // for the bill it was tapped on: another bill, or a fixed amount, starts over.
  const [creditsOff, setCreditsOff] = useState(() => creditsOffBill.get());
  const [tableAt, setTableAt] = useState<{ key: string; on: boolean } | null>(null);
  // "Show my QR" over the waiter's digits, for the change on screen when it
  // was tapped: the next change (digits, a version) brings the bill back.
  const [qrAt, setQrAt] = useState<string | null>(null);
  // "Not my bill" asks first, naming the place and the amount.
  const [notMineOpen, setNotMineOpen] = useState(false);
  /** The card this phone paid this bill with, for Paid's line. */
  const [paidWith, setPaidWith] = useState<{ billId: string; card: string } | null>(null);
  /** The credits left at the place, read after the payment. */
  const [leftAfter, setLeftAfter] = useState<{ billId: string; text: string } | null>(null);
  const [slowFor, setSlowFor] = useState<string | null>(null);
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
  /** On Cash pay: a phone put away now is excused for the whole ticket. */
  const paying = useRef(false);
  // YOUR CREDITS UNDER THE QR (MESITA-5194): Pay Bill opens with no place.
  // Opened from a place, the same read names its credits over the QR
  // (MESITA-6292, the deleted web guest app's PayCodeScreen `here`).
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

  const apply = useCallback((next: PayCodeRead, startedAt: number) => {
    remember({ type: "read", billId: next.bill?.id ?? null, startedAt });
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
    const key = `${b ? `${b.id}:${b.state}:${b.version}:${b.notReceived}` : ""}:${next.typing ? `${next.typing.step}:${next.typing.billCents}:${next.typing.tipCents}` : ""}`;
    if (key !== seen.current) {
      seen.current = key;
      setArmedAt(Date.now() + 1000);
      if (isEnded(b)) setNote(null);
    }
    setRead(next);
  }, [owner]);

  const refresh = useCallback(async () => {
    const turn = order.start();
    try {
      const next = await readPayCode({ billId: following.current ?? undefined });
      if (alive.current && order.take(turn, next.bill)) apply(next, turn.startedAt);
    } catch {
      if (alive.current && order.missed(turn)) setMisses((count) => count + 1);
    }
  }, [apply, order]);

  const mint = useCallback(async () => {
    lastMintAt.current = Date.now();
    const turn = order.start();
    try {
      const next = await readPayCode({ mint: true, placeId, billId: following.current ?? undefined });
      if (!alive.current) return;
      if (order.take(turn, next.bill)) apply(next, turn.startedAt);
      // A newer read landed first: its bill stays, and this QR is still the new one.
      else if (next.code && order.current(turn)) {
        setKept(next.code);
        writeKeptCode(owner, next.code);
      }
    } catch {
      if (!alive.current || !order.missed(turn)) return;
      // No signal: the last QR still works until it ends, even after a restart.
      const stored = await readKeptCode(owner);
      if (!alive.current) return;
      if (stored) setKept((held) => held ?? stored);
      setFailed(true);
    }
  }, [apply, order, placeId, owner]);

  useEffect(() => {
    alive.current = true;
    void mint();
    return () => {
      alive.current = false;
    };
  }, [mint]);

  // PAID IS FINAL (MESITA-6786): the reads, the re-mint and the keep-awake stop.
  const billPaid = read?.bill?.state === "paid";
  // The re-mint waits by the server's clock (the skew), a minute before the
  // code expires; a code already near or past its end, or a phone clock far
  // off, still waits REMINT_MIN_MS after the last mint, so it never re-mints
  // every second.
  useEffect(() => {
    const code = read?.code ?? kept;
    if (!code || billPaid) return;
    const expires = Date.parse(code.expiresAt);
    const now = Date.now();
    const due = Number.isFinite(expires) ? expires - (now + (skewRef.current ?? 0)) - 60_000 : 0;
    const floor = lastMintAt.current + REMINT_MIN_MS - now;
    const id = setTimeout(() => void mint(), Math.max(due, floor, 0));
    return () => clearTimeout(id);
  }, [read?.code, kept, billPaid, mint]);

  // The poll restarts only when what it waits on changes, not on every answer.
  const billLive = isLive(read?.bill ?? null);
  const billEnded = isEnded(read?.bill ?? null);
  const billKey = read?.bill ? `${read.bill.id}:${read.bill.state}:${read.bill.version}:${read.bill.notReceived}` : "";
  useEffect(() => {
    if (billPaid) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const since = Date.now();
    // NO FAST LOOP (MESITA-5824), as the web: with a live bill one read every
    // BILL_READ_MS, the guest's heartbeat and the fallback when the bill's
    // topic is not joined (MESITA-5939). The QR waiting for its scan, and an
    // ended ticket waiting for the waiter's next one, every 3 s; an ended one
    // only every 15 s after a minute (MESITA-6785). One call at a time.
    const wait = () => (billLive ? BILL_READ_MS : idleReadEvery(billEnded ? Date.now() - since : null));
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
      if (billLive && following.current) awayPayBill(following.current, paying.current);
    });
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, [billLive, billEnded, billPaid, billKey, refresh]);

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

  const code = read?.code ?? kept;
  const phase = codePhase({
    bill,
    typing: preview,
    hideWriting: qrAt === changeKey,
  });
  const stale = hidePayable(misses);

  // PAID STAYS UNTIL THE GUEST TAPS (MESITA-6786): See ticket opens the visit
  // in place of this screen. The bill's attempt id is its visit id (one row,
  // guestBillView). The credits, the tickets and the places are read again at
  // once; "Credits left here" shows only from that read. A link to a bill that
  // was already paid goes straight to its ticket.
  const router = useRouter();
  const queries = useQueryClient();
  const paidId = phase === "paid" && bill ? bill.id : null;
  const paidPlace = bill?.place.id ?? null;
  const receiptId = phase === "paid" ? (bill?.attemptId ?? null) : null;
  const opened = useRef(false);
  const firstState = useRef<string | null>(null);
  const openReceipt = useCallback((id: string) => router.replace({ pathname: "/tickets/visit", params: { id } }), [router]);
  useEffect(() => {
    if (bill) firstState.current ??= bill.state;
  }, [bill]);
  useEffect(() => {
    if (!paidId || opened.current) return;
    opened.current = true;
    void queries.invalidateQueries({ queryKey: WALLET_KEY });
    void queries.invalidateQueries({ queryKey: ["tickets"] });
    if (initialBillId && firstState.current === "paid" && receiptId) return openReceipt(receiptId);
    void listPayPlaces(null)
      .then((rows) => {
        queries.setQueryData(["pay-places", null, null], rows);
        void queries.invalidateQueries({ queryKey: ["pay-places"], refetchType: "none" });
        const row = rows.find((p) => p.place_id === paidPlace);
        if (alive.current && row) setLeftAfter({ billId: paidId, text: moneyLabel(row.available_cents ?? 0, row.currency ?? "mxn") });
      })
      .catch(() => undefined);
  }, [paidId, paidPlace, receiptId, initialBillId, openReceipt, queries]);

  // Confirming past 20 seconds says so: the guest can go.
  const waitingId = phase === "confirming" && bill && !bill.checking ? bill.id : null;
  useEffect(() => {
    if (!waitingId) return;
    const id = setTimeout(() => setSlowFor(waitingId), SLOW_MS);
    return () => clearTimeout(id);
  }, [waitingId]);

  // Another bill is another payment: nothing remembered for the last one.
  const billId = bill?.id ?? "";
  // What this bill asks with the guest's switch; the credits it would take.
  const useCredits = creditsOff !== billId || billId === "";
  const asked = bill && phase === "sent" ? quoteWith(bill, useCredits) : bill;
  if (memory.billId !== billId) remember({ type: "bill", billId });

  // THE SAVED CARDS (MESITA-6656, 6785): read once the bill could take one or
  // a Prepay could charge one.
  const cards = useBillCards(phase === "sent" && !!bill?.quote, billCardCharge(asked) !== null);
  const prepayCard = cardFor(cards.read, memory);
  // PREPAY INSIDE PAY BILL (MESITA-5145): the box sits on the Payment step.
  const offer = useBillOffer({ bill, active: phase === "sent" && !!bill?.quote && !stale && useCredits, card: prepayCard, refresh });

  const choice = asked && phase === "sent"
    ? payChoice({ bill: asked, cards: cards.read, memory, prepayProcessing: offer.processing, stale, now })
    : null;
  // An option that came on by itself stays on until the guest taps.
  const keep = pickToKeep(choice, memory);
  if (keep) remember({ type: "on", pick: keep });

  // Which bill the card sheet is open on.
  const [changing, setChanging] = useState<string | null>(null);
  const addCard = () => router.push({ pathname: "/add-card", params: { billId } });
  // The card just added from this bill is the one it uses.
  useFocusEffect(
    useCallback(() => {
      const added = billId ? addedCards.take(billId) : null;
      if (added) remember({ type: "tap", pick: { kind: "card", id: added } });
    }, [billId]),
  );

  // ONE CARD PAY, TO ITS ANSWER (card-charge.ts): the bank's check opens over
  // this screen; a closed check and a lost answer are asked again.
  const charging = useRef(false);
  const resumed = useRef<string | null>(null);
  const charge = useCallback(
    async (pay: CardPay) => {
      if (charging.current) return;
      charging.current = true;
      setBusy("card");
      setNote(null);
      setBankOpen(null);
      sentCardPays.set(pay);
      resumed.current = pay.billId;
      const ended = await payCardBill({
        send: () => payBillByCard(pay.billId, pay.version, pay.cardId, pay.useCredits),
        bankCheck: runBankCheck,
        onReplay: (why) => {
          if (why === "bank_check") report(new Error("bill_card_asked_again"), { why, bill_id: pay.billId });
        },
      });
      charging.current = false;
      if (!alive.current) return;
      if (ended.end === "lost") {
        remember({ type: "lost", at: Date.now() });
        report(new Error("bill_card_answer_lost"), { bill_id: pay.billId, code: String(ended.code) });
      } else if (ended.end === "check") setBankOpen(pay.billId);
      else if (ended.end === "refused") {
        sentCardPays.clear(pay.billId);
        remember({ type: "refused", cardId: pay.cardId, code: ended.code, line: ended.line });
        if (ended.code === "card_not_found") cards.refetch();
      } else if (ended.end === "read") sentCardPays.clear(pay.billId);
      await refresh();
      if (alive.current) setBusy(null);
    },
    [refresh, cards],
  );

  // BACK TO A BILL THAT IS CONFIRMING (MESITA-6785): this phone knows the Pay
  // it sent, so it is asked once where it stands.
  const confirmingId = phase === "confirming" && bill && !bill.checking ? bill.id : null;
  useEffect(() => {
    if (!confirmingId || charging.current || resumed.current === confirmingId || bankOpen === confirmingId) return;
    const pay = sentCardPays.get(confirmingId);
    if (!pay) return;
    resumed.current = confirmingId;
    const id = setTimeout(() => void charge(pay), 0);
    return () => clearTimeout(id);
  }, [confirmingId, bankOpen, charge]);

  // PAY ANOTHER WAY (MESITA-6799): the server cancels the charge at Stripe
  // first, and the bill comes back open. The bank's yes may win: then it is paid.
  const otherWay = async (id: string) => {
    if (busy || charging.current) return;
    setBusy("other_way");
    setNote(null);
    try {
      await answerBill(id, "other_way");
      sentCardPays.clear(id);
      if (alive.current) setBankOpen(null);
    } catch (error) {
      if (alive.current) setNote(error instanceof EdgeError && error.kind === "refusal" ? error.message : i18n.t("pay.choice.otherWayFailed"));
    }
    await refresh();
    if (alive.current) setBusy(null);
  };

  // A payment nobody can see for half a minute: said once, codes only.
  const lostAsk = choice?.locked === true && memory.lostAt !== null && now - memory.lostAt >= LOST_ASK_MS;
  useEffect(() => {
    if (lostAsk) report(new Error("bill_card_unknown_30s"), { bill_id: billId });
  }, [lostAsk, billId]);

  const pay = () => {
    if (!bill || !choice?.send || busy) return;
    if (choice.send.tender === "card") {
      const { cardId } = choice.send;
      if (choice.card?.state === "ready") setPaidWith({ billId: bill.id, card: cardDots(choice.card.card) });
      return void charge({ billId: bill.id, version: bill.version, cardId, useCredits });
    }
    // The table: nothing is sent until the guest says they paid.
    if (choice.send.tender === "table") return payAtTable();
    void answer("accept");
  };

  // CASH PAY (MESITA-7096): the guest is paying their waiter, so their phone
  // may go away and only the ticket's clock can end it.
  const tableKey = bill ? `${bill.id}:${bill.version}` : "";
  const payAtTable = () => {
    if (!bill) return;
    setNote(null);
    setTableAt({ key: tableKey, on: true });
    awayPayBill(bill.id, true);
  };
  const changeMethod = () => {
    setNote(null);
    setTableAt({ key: tableKey, on: false });
  };
  // The waiter's "Not yet" lands here by itself; Change method leaves it.
  const atTable = phase === "sent" && choice?.ask !== "credits" && (tableAt?.key === tableKey ? tableAt.on : bill?.notReceived === true);
  useEffect(() => {
    paying.current = atTable;
  }, [atTable]);

  /** Another QR with nothing followed: the bill on screen and every read of it
   *  are dropped first, or the server would answer with that bill again. */
  const newQr = async () => {
    following.current = null;
    order.clear();
    setRead(null);
    setKept(null);
    setFailed(false);
    setMisses(0);
    setNote(null);
    dropKeptCode();
    await mint();
  };

  const answer = async (action: "accept" | "decline" | "not_mine" | "cancel") => {
    if (!bill || busy) return;
    setBusy(action === "not_mine" ? "decline" : action);
    setNote(null);
    try {
      await answerBill(bill.id, action, bill.version, useCredits);
      if (action === "not_mine") await newQr();
      else await refresh();
    } catch (error) {
      setNote(i18n.t(error instanceof EdgeError && error.status !== null && error.status < 500 ? "pay.code.notThrough" : "pay.code.noConnection"));
      await refresh();
    } finally {
      if (alive.current) {
        setBusy(null);
        setCancelOpen(false);
        setNotMineOpen(false);
      }
    }
  };

  // CANCEL: "Cancelling…" until the server answers; nothing in 5 s
  // gives Cancel back with one line. A late yes still ends it on the next read.
  const cancelTicket = async () => {
    if (!bill || cancelling) return;
    const n = ++cancelSeq.current;
    following.current = bill.id;
    setCancelOpen(false);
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
        // Paid and ended are drawn from the read below.
        if (code === "confirming") setNote(i18n.t(CONFIRMING_LINE));
        else if (code !== "paid" && code !== "ended") setNote(error instanceof EdgeError && error.status !== null && error.status < 500 && code !== "try_again" ? error.message : i18n.t(CANCEL_FAILED));
      }
    } finally {
      clearTimeout(late);
    }
    await refresh();
    if (alive.current && cancelSeq.current === n) setCancelling(false);
  };

  const over = phase === "over" && !!bill && isEnded(bill);
  const placeName = bill?.place.name ?? here?.name ?? null;
  const currency = bill?.currency ?? "mxn";
  const money = (cents: number) => moneyLabel(cents, currency);
  const quote = asked?.quote ?? null;
  const owed = quote ? money(quote.outsideCents) : null;
  const charged = busy === "card";
  // A card payment with no answer: nobody pays until a read says where it is.
  const unanswered = phase === "sent" && choice?.locked === true;
  const bankAsks = phase === "confirming" && !!bill && !bill.checking && bankOpen === bill.id;
  // RECONNECTING (MESITA-5780): the waiter gone while they type. From Send on
  // their phone is not needed (MESITA-7096). It never ends anything here: only
  // the server's read does.
  const away = bill?.state === "open" && (liveBill.waiterAway || bill.otherQuietS !== null);
  const awayLeft = away && read ? awayCountdown(bill.otherQuietS, read.readAt, now) : null;
  const notice = over || phase === "paid" ? null : billNotice({
    offline: stale ? connectionLine(bill, unanswered) : null,
    away: away ? `${t("pay.reconnecting")}${awayLeft ? ` · ${t("pay.closesIn", { time: awayLeft })}` : ""}` : null,
    failed: note,
    ending: ticket && phase !== "qr" && (ticket.warn || ticket.ending) ? ticket.text : null,
    info: phase === "qr" && read?.checkoutLimit && bill?.state !== "open" ? t("pay.checkoutLimit")
      : phase === "sent" && bill && newTicket === bill.id ? t("pay.code.newTicket")
      : phase === "sent" && bill?.place.id && placeId && bill.place.id !== placeId ? t("pay.code.otherPlace")
      : null,
  });
  const stepAt = phase === "paid" ? 5 : atTable || phase === "accepted" ? 4 : phase === "sent" || phase === "confirming" ? 3 : phase === "writing" || phase === "declined" ? 2 : 1;
  const names = STEP_KEYS.map((key) => (key === "QR" ? key : t(key)));
  const card = paidWith && paidWith.billId === bill?.id ? paidWith.card : null;
  const buttons = ((): FootButton[] => {
    if (phase === "writing") return [{ label: t("pay.bill.myQr"), kind: "line", onPress: () => { setQrAt(changeKey); void mint(); } }];
    if (phase === "over") {
      return paymentsOn
        ? [{ label: t("pay.bill.newQr"), onPress: () => void newQr() }, { label: t("pay.backToPay"), kind: "line", onPress: onClose }]
        : [{ label: t("pay.bill.done"), onPress: onClose }];
    }
    if (phase === "paid" && bill) {
      return [
        { label: t("pay.bill.done"), onPress: onClose },
        { label: t("pay.bill.share"), kind: "line", onPress: () => void Share.share({ message: receiptText(bill, card, t) }).catch(() => undefined) },
      ];
    }
    if (phase === "confirming") {
      if (!bill || bill.checking || charged) return [];
      const sent = sentCardPays.get(bill.id);
      // A phone that no longer holds the Pay it sent has no check to continue.
      if (!bankAsks && (sent || slowFor !== bill.id)) return [];
      return [
        ...(bankAsks && sent ? [{ label: t("pay.choice.bankCheck"), disabled: busy !== null, onPress: () => void charge(sent) }] : []),
        { label: t("pay.choice.otherWay"), kind: "line" as const, busy: busy === "other_way", onPress: () => void otherWay(bill.id) },
      ];
    }
    if (phase === "sent" && quote && choice && !stale && !unanswered) {
      const closed = now < armedAt || busy === "decline" || busy === "cancel";
      if (atTable) {
        return [
          { label: t("pay.bill.iPaid"), busy: busy === "accept", disabled: closed, onPress: () => void answer("accept") },
          { label: t("pay.bill.changeMethod"), kind: "line", disabled: busy !== null, onPress: changeMethod },
        ];
      }
      return [{
        label: charged ? t("pay.bill.paying", { amount: money(quote.outsideCents) }) : choice.button,
        spoken: choice.ask === "credits" ? t("pay.code.useCreditsLabel", { amount: money(quote.creditCents) }) : undefined,
        busy: charged || busy === "accept",
        disabled: closed || !choice.send,
        onPress: pay,
      }];
    }
    return [];
  })();
  // CANCEL while nothing is paid: on the QR, the amount, the method and a
  // wrong amount. A live bill asks first, then ends for both; with none the
  // page closes. From Cash pay on there is no way out but the buttons, except
  // Close on a payment that is taking long: it goes on without the screen.
  const stuck = phase === "confirming" && !!bill && (bill.checking || slowFor === bill.id);
  const leave = stuck || lostAsk ? { label: t("pay.bill.close"), onPress: onClose }
    : phase === "paid" || phase === "over" || phase === "accepted" || phase === "confirming" || atTable || charged || unanswered ? null
    : cancelling ? { label: t("pay.bill.cancelling"), disabled: true, onPress: onClose }
    : cancellable ? { label: t("pay.bill.cancel"), spoken: t("pay.code.cancelLabel"), onPress: () => setCancelOpen(true) }
    : { label: t("pay.bill.cancel"), onPress: onClose };
  const timed = ticket && phase !== "qr" ? ticket : null;
  // What an ended ticket gives back: the credits this phone saw on hold.
  const back = over && held.includes(bill.id) && quote && quote.creditCents > 0 ? money(quote.creditCents) : null;
  const why = !over ? ""
    : ranOut(bill) ? t(back ? "pay.bill.timeOutBack" : "pay.bill.timeOut", { amount: back ?? "" })
    : `${endedSentence(bill, locale)}${back ? ` ${t("pay.bill.creditsBack", { amount: back })}` : ""}`;

  if (!paymentsOn && !bill && !initialBillId) return <Redirect href="/" />;
  return (
    <Screen
      tint={colors.paper}
      header={
        <TaskHeader
          title={t("pay.payBill")}
          line={placeName}
          leave={leave}
          right={timed ? <Text role="taskClock" tone={timed.warn ? "wait" : "ink"} accessibilityLabel={timed.text}>{timed.time}</Text> : null}
          steps={over ? null : { names, at: stepAt, spoken: t("pay.strip.stepOf", { n: stepAt, count: String(names.length), name: names[stepAt - 1] }) }}
        />
      }
      foot={<TaskFoot box buttons={buttons} />}
    >
      {/* The waiter scans this screen: it never dims until the bill is paid. */}
      {phase === "paid" ? null : <Awake />}
      {notice ? <Notice notice={notice} /> : null}
      {phase === "qr" ? <QrBox code={code} failed={failed && !code} credits={here && (here.available_cents ?? 0) > 0 ? moneyLabel(here.available_cents ?? 0, here.currency ?? "mxn") : null} onRetry={() => void mint()} /> : null}
      {phase === "qr" && placeId === "" && !bill ? <YourCredits places={places.data ?? []} /> : null}
      {phase === "writing" ? (
        <Stage
          kicker={t("pay.bill.typing")}
          amount={money((preview?.billCents ?? 0) + (preview?.tipCents ?? 0))}
          line={t(preview && preview.tipCents > 0 ? "pay.bill.withTip" : "pay.bill.noTip", { bill: money(preview?.billCents ?? 0), tip: money(preview?.tipCents ?? 0) })}
        />
      ) : null}
      {phase === "declined" && bill ? <Stage waiting title={t("pay.bill.askedFix")} amount={bill.billCents ? money(bill.billCents + bill.tipCents) : null} line={t("pay.bill.fixing")} /> : null}
      {/* No answer to a card payment: what it was, and that nobody pays again. */}
      {unanswered ? <Stage waiting title={t("pay.bill.checking")} amount={owed} line={choice?.message?.text ?? null} /> : null}
      {/* No fresh read: the total on the phone may be old, so it is not shown. */}
      {phase === "sent" && stale && !unanswered ? <Stage waiting title={t("pay.reconnecting")} amount={null} /> : null}
      {atTable && !stale && !unanswered ? (
        <Stage title={t(bill?.notReceived ? "pay.bill.notReceived" : "pay.bill.payWaiter")} amount={owed} line={t(bill?.notReceived ? "pay.bill.payAgain" : "pay.choice.cashOrTerminal")} />
      ) : null}
      {phase === "sent" && bill && asked && choice && !stale && !atTable && !unanswered ? (
        <>
          <BillLines
            bill={asked}
            credits={bill.quote?.creditCents ?? 0}
            using={useCredits}
            locked={busy !== null || offer.processing}
            onUse={() => {
              const off = useCredits ? billId : null;
              creditsOffBill.set(off);
              setCreditsOff(off);
            }}
          />
          <HowToPay
            choice={choice}
            currency={currency}
            busy={busy !== null}
            onPick={(pick) => remember({ type: "tap", pick })}
            onChange={() => setChanging(billId)}
            onRetry={cards.refetch}
            onAdd={addCard}
          />
          <PrepayLine key={billId} offer={offer} place={placeName ?? t("pay.code.aPlace")} outsideCents={choice.cents} />
          <Links
            links={[
              { label: t("pay.bill.wrongAmount"), disabled: busy !== null, onPress: () => void answer("decline") },
              { label: t("pay.bill.notMine"), disabled: busy !== null, onPress: () => setNotMineOpen(true) },
            ]}
          />
        </>
      ) : null}
      {phase === "accepted" ? <Stage waiting title={t("pay.bill.youPaid")} amount={owed} line={t("pay.code.waitingWaiter")} /> : null}
      {phase === "confirming" && bill ? (
        bankAsks && !charged
          ? <Stage title={t("pay.bill.bankTitle")} amount={owed} line={t("pay.bill.bankLine")} />
          : <Stage waiting title={t("pay.bill.checking")} amount={owed} line={t(bill.checking ? CHECKING_LINE : slowFor === bill.id ? "pay.guest.slow" : "pay.choice.lost")} />
      ) : null}
      {phase === "paid" && bill ? <PaidPage bill={bill} card={card} left={leftAfter?.billId === bill.id ? leftAfter.text : null} /> : null}
      {over ? <EndedPage why={why} already={maybePaidAtTable(bill) ? t("pay.bill.alreadyPaid") : null} heading={endedHeading} /> : null}
      {/* A Prepay still running when the bill window ended stays on screen
          (MESITA-6292). */}
      {phase !== "sent" && offer.processing ? <PrepayLine offer={offer} place={placeName ?? t("pay.code.aPlace")} outsideCents={0} /> : null}
      {/* CHANGE (MESITA-6797): another saved card, for this bill only. It
          closes with the question it answers. */}
      {changing === billId && phase === "sent" && !stale && !busy && cards.read.state === "read" && choice?.card?.state === "ready" && !choice.locked ? (
        <PickCardSheet
          bill
          cards={cards.read.cards}
          current={choice.card.card.id}
          onPick={(id) => {
            setChanging(null);
            remember({ type: "tap", pick: { kind: "card", id } });
          }}
          onAddCard={() => {
            setChanging(null);
            addCard();
          }}
          onClose={() => setChanging(null)}
        />
      ) : null}
      {bill?.testMode ? <FootLine>{t("me.methods.testMode")}</FootLine> : null}
      <Ask open={cancelOpen && cancellable} title={t("pay.code.cancelTitle")} body={t("pay.code.cancelBody")} keep="Keep ticket" go="Cancel ticket" busy={cancelling} onKeep={() => setCancelOpen(false)} onGo={() => void cancelTicket()} />
      <Ask open={notMineOpen && phase === "sent"} title={t("pay.bill.notMineTitle")} body={t("pay.bill.notMineBody", { place: placeName ?? t("pay.code.aPlace"), amount: money((bill?.billCents ?? 0) + (bill?.tipCents ?? 0)) })} keep={t("pay.bill.notMineKeep")} go={t("pay.bill.notMine")} busy={busy === "decline"} onKeep={() => setNotMineOpen(false)} onGo={() => void answer("not_mine")} />
    </Screen>
  );
}

function Awake() {
  useKeepAwake();
  return null;
}

/** A question before something ends. */
function Ask({ open, title, body, keep, go, busy, onKeep, onGo }: { open: boolean; title: string; body: string; keep: string; go: string; busy: boolean; onKeep: () => void; onGo: () => void }) {
  return (
    <Sheet open={open} onClose={onKeep}>
      <Text role="title">{title}</Text>
      <Text role="body" tone="muted">{body}</Text>
      <Button label={keep} kind="secondary" onPress={onKeep} />
      <Button label={go} kind="danger" busy={busy} disabled={busy} onPress={onGo} />
    </Sheet>
  );
}

/** The five steps, in the guest's language and spoken in it (MESITA-5954);
 *  "QR" stays. Always all five: a card skips Cash pay, it never shortens the
 *  bar (Pato, MESITA-7096). */
const STEP_KEYS = ["QR", "pay.strip.amount", "pay.strip.method", "pay.strip.cash", "pay.strip.receipt"] as const;
