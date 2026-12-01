import { useQuery } from "@tanstack/react-query";
import { useNavigation } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, findNodeHandle, Modal, Pressable, StyleSheet, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { StatusBox, type TicketStatus } from "@/components/status-box";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { colors, disabledOpacity, radius, space } from "@/theme";

import { answerBill, listPayPlaces, readPayCode, type PayCode, type PayCodeRead } from "../api";
import { hasCredits, type PayPlace } from "../places";
import { PlacePhoto } from "./photo";
import { payLabel } from "../bill-offer";
import { useBillOffer } from "./bill-box";
import { canCancel, clockSkew, codePhase, connectionLine, endedLine, endedWhy, hidePayable, quietLine, isEnded, isLive, needsGuest, ticketClock, TICKET_MINUTES, type GuestBill } from "../visit";

// TEN MINUTES (MESITA-5236), the web's PayCodeScreen: every ticket step (open,
// sent, declined, accepted) shows "9:41 left" from the server's deadline and
// its clock, never the phone's alone; the header ✕ ends the ticket for both
// sides after a confirm. Confirming has no ✕ and no clock. Back only navigates.
const CANCEL_WAIT_MS = 5000;
const CANCEL_FAILED = "Couldn't cancel. Try again.";
const CONFIRMING_LINE = "Payment in progress. This can take a few seconds.";
/** A payment stuck past the review cap (MESITA-5274), the web's. */
const CHECKING_LINE = "Mesita is checking this payment. Don't pay again: you'll see the result here.";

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
  const [read, setRead] = useState<PayCodeRead | null>(null);
  const [kept, setKept] = useState<PayCode | null>(null);
  const [misses, setMisses] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<"accept" | "decline" | "cancel" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [hideWriting, setHideWriting] = useState(false);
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
  const places = useQuery({ queryKey: ["pay-places", null, null], queryFn: ({ signal }) => listPayPlaces(null, signal), enabled: placeId === "" });
  const seen = useRef("");
  const alive = useRef(true);

  const apply = useCallback((next: PayCodeRead) => {
    const k = clockSkew(next.serverTime, next.readAt);
    if (k !== null) setSkew(k);
    setMisses(0);
    setFailed(false);
    if (next.closed) setKept(null);
    else if (next.code) setKept(next.code);
    if (!next.typing) setHideWriting(false);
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
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await readPayCode({ billId: following.current ?? undefined });
      if (alive.current) apply(next);
    } catch {
      if (alive.current) setMisses((count) => count + 1);
    }
  }, [apply]);

  const mint = useCallback(async () => {
    try {
      const next = await readPayCode({ mint: true, placeId, billId: following.current ?? undefined });
      if (alive.current) apply(next);
    } catch {
      if (!alive.current) return;
      setFailed(true);
    }
  }, [apply, placeId]);

  useEffect(() => {
    alive.current = true;
    void mint();
    return () => {
      alive.current = false;
    };
  }, [mint]);

  useEffect(() => {
    const code = read?.code ?? kept;
    if (!code || read?.closed) return;
    const wait = Math.max(Date.parse(code.expiresAt) - Date.now() - 60_000, 1000);
    const id = setTimeout(() => void mint(), wait);
    return () => clearTimeout(id);
  }, [read?.code, read?.closed, kept, mint]);

  // The poll restarts only when what it waits on changes, not on every answer.
  const typingNow = !!read?.typing;
  const handshake = needsGuest(read?.bill ?? null) || read?.bill?.state === "declined";
  const billKey = read?.bill ? `${read.bill.id}:${read.bill.state}:${read.bill.version}:${read.bill.waiterReady}` : "";
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const since = Date.now();
    // MESITA-5230: 200 ms after each answer while a bill waits on the
    // handshake, for 30 s after it last changed, then 1 s; as the web. One
    // call at a time, so the read's own time sets the real pace.
    const wait = () => (typingNow ? 250 : handshake ? (Date.now() - since < 30_000 ? 200 : 1000) : 3000);
    const tick = (ms: number) => {
      timer = setTimeout(async () => {
        if (stopped) return;
        if (AppState.currentState === "active") await refresh();
        if (!stopped) tick(wait());
      }, ms);
    };
    tick(handshake ? 200 : 1000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, [typingNow, handshake, billKey, refresh]);

  const bill = read?.bill ?? null;
  const live = isLive(bill);
  const cancellable = canCancel(bill);
  // THE CLOCK STARTS AT THE SCAN (Pato, MESITA-5290): before the code, the
  // scan's clock while a waiter is typing.
  const scanDeadline = !bill && read?.typing?.deadlineAt ? read.typing.deadlineAt : null;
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
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel ticket" disabled={cancelling} onPress={() => setCancelOpen(true)} style={[styles.close, cancelling && styles.locked]}>
              <Icon name="x" size={24} strokeWidth={2.25} />
            </Pressable>
          )
        : undefined,
    });
  }, [navigation, cancellable, cancelling]);
  const code = read?.closed ? null : (read?.code ?? kept);
  const phase = codePhase({
    closed: read?.closed === true,
    bill,
    typing: read?.typing ?? null,
    showQr,
    hideWriting,
  });
  const stale = hidePayable(misses);

  // PREPAY INSIDE PAY BILL (MESITA-5145): the box sits on the Payment step.
  const offer = useBillOffer({ bill, active: phase === "sent" && !!bill?.quote && !stale, refresh });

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
        await mint();
      } else await refresh();
    } catch (error) {
      setNote(error instanceof EdgeError && error.status !== null && error.status < 500 ? "That did not go through." : "No connection.");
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
      setNote(CANCEL_FAILED);
    }, CANCEL_WAIT_MS);
    try {
      await answerBill(bill.id, "cancel");
    } catch (error) {
      if (alive.current && cancelSeq.current === n) {
        const code = error instanceof EdgeError ? error.code : null;
        // Paid opens the receipt and ended shows who ended it, on the read below.
        if (code === "confirming") setNote(CONFIRMING_LINE);
        else if (code !== "paid" && code !== "ended") setNote(error instanceof EdgeError && error.status !== null && error.status < 500 && code !== "try_again" ? error.message : CANCEL_FAILED);
      }
    } finally {
      clearTimeout(late);
    }
    await refresh();
    if (alive.current && cancelSeq.current === n) setCancelling(false);
  };

  const again = () => {
    lastEnded.current = null;
    setNewTicket(null);
    following.current = null;
    setNote(null);
    setRead(null);
    void mint();
  };

  // THE COUNTER, ON TOP OF THE STEP BAR (Pato, MESITA-5290), the web's: a grey
  // label before a scan, the live count from it, the outcome once it's over.
  const outcome: TicketStatus | null =
    phase === "confirming" ? { label: "Confirming…", tone: "amber" }
      : phase === "paid" ? { label: "Paid", tone: "green" }
      : phase === "over" ? { label: "Not paid", tone: "grey" }
      : null;
  const counter = phase === "closed" ? null : outcome ? (
    <StatusBox status={outcome} />
  ) : cancelling ? (
    <Text role="small" tone="muted" accessibilityLiveRegion="polite" style={styles.clock}>Cancelling…</Text>
  ) : ticket ? (
    <Text role="strong" tone={ticket.warn ? "wait" : "ink"} style={styles.clock}>{ticket.text}</Text>
  ) : !bill ? (
    <Text role="small" tone="muted" style={styles.clock}>{TICKET_MINUTES} min to check out</Text>
  ) : null;
  const stepAt = phase === "paid" ? 4 : phase === "sent" || phase === "accepted" || phase === "confirming" ? 3 : phase === "writing" || phase === "declined" ? 2 : 1;

  return (
    <Screen
      footer={
        <>
          <Footer phase={phase} bill={bill} busy={busy} stale={stale} armed={now < armedAt} prepay={{ processing: offer.processing, bought: offer.bought }} onAnswer={(action) => void answer(action)} onQr={() => { setShowQr(true); void mint(); }} onHideQr={() => setShowQr(false)} onWriting={() => setHideWriting(true)} onAgain={again} onClose={onClose} />
          {bill && quietLine(bill.otherQuietS) ? <Text role="small" tone="wait" accessibilityLiveRegion="polite" style={styles.clock}>{quietLine(bill.otherQuietS)}</Text> : null}
        </>
      }
    >
      {/* ONE STRIP AT THE TOP (MESITA-5290): the counter, then the step bar. */}
      <View style={styles.top}>
        {counter}
        <Steps at={stepAt} />
      </View>
      {stale ? <Text role="small" tone="muted">{connectionLine(bill)}</Text> : null}
      {phase === "closed" ? <Closed /> : null}
      {phase === "writing" && read?.typing ? <Writing typing={read.typing} currency={bill?.currency ?? "usd"} /> : null}
      {phase === "qr" ? <Qr code={code} failed={failed && !code} open={bill?.state === "open"} onRetry={() => void mint()} /> : null}
      {phase === "qr" && placeId === "" ? <YourCredits places={places.data ?? []} /> : null}
      {phase === "declined" && bill ? <Declined bill={bill} /> : null}
      {phase === "over" && bill ? <Over bill={bill} back={held.includes(bill.id)} heading={endedHeading} /> : null}
      {phase === "confirming" || phase === "paid" ? <Text role="title">{phase === "paid" ? "Paid" : "Confirming…"}</Text> : null}
      {phase === "confirming" ? <Text role="small" tone="muted">{bill?.checking ? CHECKING_LINE : CONFIRMING_LINE}</Text> : null}
      {(phase === "sent" || phase === "accepted" || phase === "paid") && bill?.quote && !stale ? (
        <Ticket bill={bill} openedId={placeId} onWhy={() => setWhy(true)} />
      ) : null}
      {phase === "sent" ? offer.box : null}
      {phase === "sent" || phase === "accepted" ? <Handshake you={bill?.state === "accepted"} waiter={bill?.waiterReady === true} /> : null}
      {phase === "accepted" && !stale ? <Text role="small" tone="muted">Waiting for your waiter</Text> : null}
      {phase === "sent" && bill && newTicket === bill.id ? <Text role="strong" accessibilityLiveRegion="polite">New ticket from your waiter</Text> : null}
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
  onAnswer,
  onQr,
  onHideQr,
  onWriting,
  onAgain,
  onClose,
}: {
  phase: string;
  bill: GuestBill | null;
  busy: string | null;
  stale: boolean;
  armed: boolean;
  prepay: { processing: boolean; bought: boolean };
  onAnswer: (action: "accept" | "decline" | "not_mine") => void;
  onQr: () => void;
  onHideQr: () => void;
  onWriting: () => void;
  onAgain: () => void;
  onClose: () => void;
}) {
  if (phase === "writing") return <Button label="Show my QR" kind="quiet" onPress={onWriting} />;
  if (phase === "qr" && bill?.state === "accepted") return <Button label="Back to the bill" kind="quiet" onPress={onHideQr} />;
  if (phase === "closed" || phase === "over") return <Button label={phase === "over" ? "Start a new checkout" : "Show my QR"} onPress={onAgain} />;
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
    return (
      <View style={styles.payRow}>
        <Button label={busy === "decline" ? "Declining" : "Decline"} kind="quiet" busy={busy === "decline"} disabled={busy !== null} onPress={() => onAnswer("decline")} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={owed === 0 ? `Use ${moneyLabel(bill.quote.creditCents, bill.currency)} of my credits` : `I paid ${moneyLabel(owed, bill.currency)} to my waiter`}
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
  return <Button label="Close" kind="secondary" onPress={onClose} />;
}

function Closed() {
  return (
    <View style={styles.center}>
      <Text role="title">Ticket closed</Text>
      <Text role="body">Too many wrong waiter codes.</Text>
      <Text role="small" tone="muted">Nothing was paid. Show a new QR to try again.</Text>
    </View>
  );
}

function Writing({ typing, currency }: { typing: { billCents: number; tipCents: number; step: "bill" | "tip" | "code" }; currency: string }) {
  const coding = typing.step === "code" && typing.billCents === 0;
  const words = coding ? "Your waiter is entering their code" : typing.step === "bill" ? "Your waiter is writing your bill" : typing.step === "tip" ? "Your waiter is writing the tip" : "Your bill is ready";
  return (
    <View style={styles.center}>
      <Text role="caption" style={styles.live}>Live</Text>
      <Text role="body" tone="muted">{words}</Text>
      <Text role="title">{moneyLabel(typing.billCents + typing.tipCents, currency)}</Text>
      <Text role="small" tone="muted">You check it and pay next. Nothing is paid yet.</Text>
    </View>
  );
}

function Qr({ code, failed, open, onRetry }: { code: PayCode | null; failed: boolean; open: boolean; onRetry: () => void }) {
  return (
    <View style={styles.center}>
      <Text role="heading">Show this to your waiter</Text>
      {open ? <Text role="small" tone="muted">Waiting for your waiter</Text> : null}
      {code ? (
        <View accessibilityLabel="Your Mesita QR" style={styles.qr}>
          <QRCode value={code.url} size={240} color={colors.ink} backgroundColor={colors.paper} />
        </View>
      ) : failed ? (
        <Button label="Try again" kind="quiet" onPress={onRetry} />
      ) : (
        <Text role="body" tone="muted">Loading your QR.</Text>
      )}
    </View>
  );
}

/** YOUR CREDITS (Pato, 2026-11-29, MESITA-5194, the web's YourCredits):
 *  every place the guest holds credits at, most first; the waiter's code
 *  names the place. Nothing with none. */
function YourCredits({ places }: { places: PayPlace[] }) {
  const held = places.filter(hasCredits).sort((a, b) => (b.available_cents ?? 0) - (a.available_cents ?? 0));
  if (held.length === 0) return null;
  return (
    <View style={styles.credits}>
      <Text role="strong" tone="onInk" style={styles.creditsTitle}>Your credits</Text>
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

/** Declined is live (MESITA-5236): the waiter fixes it and sends it again. */
function Declined({ bill }: { bill: GuestBill }) {
  const took = bill.tookCents;
  return (
    <View style={styles.center}>
      <Text role="heading" accessibilityLiveRegion="polite">You declined · waiting for your waiter</Text>
      <Text role="small" tone="muted">
        {`Your waiter can fix it and send it again. It shows up here.${took !== null && took > 0 ? ` If you paid ${moneyLabel(took, bill.currency)}, ask for it back.` : ""}`}
      </Text>
    </View>
  );
}

/** Over unpaid: who ended it, the credits a hold gave back, the QR again. */
function Over({ bill, back, heading }: { bill: GuestBill; back: boolean; heading: RefObject<ComponentRef<typeof View> | null> }) {
  // A FAILED CHECKOUT, IN FULL (Pato, MESITA-5271), the web's: what the bill
  // was, where the credits are, the cash or card handed over, and that paying
  // means a new one.
  const took = bill.tookCents;
  const taken = took !== null && took > 0;
  const fact = (label: string, value: string, good = false) => (
    <View style={styles.fact}>
      <Text role="small" tone="muted">{label}</Text>
      <Text role="strong" tone={good ? "good" : undefined}>{value}</Text>
    </View>
  );
  return (
    <View style={styles.center}>
      <Text role="title">Not paid</Text>
      <View ref={heading} accessible accessibilityRole="header">
        <Text role="strong">{endedLine(bill)}</Text>
      </View>
      <Text role="small" tone="muted">{endedWhy(bill)}</Text>
      <View style={styles.facts}>
        {bill.billCents ? fact("Bill", moneyLabel(bill.billCents + bill.tipCents, bill.currency)) : null}
        {fact("Your credits", back ? "Back in your Wallet" : "Not used", back)}
        {fact("Cash or card", taken ? `Waiter took ${moneyLabel(took, bill.currency)}` : "Nothing recorded")}
      </View>
      <Text role="small" tone="muted">
        {taken ? "Show your waiter this screen and ask for it back, or pay again with a new checkout." : "If you already paid, show this screen to the staff. To pay with Mesita, start a new checkout."}
      </Text>
    </View>
  );
}

function Ticket({ bill, openedId, onWhy }: { bill: GuestBill; openedId: string; onWhy: () => void }) {
  const quote = bill.quote;
  if (!quote) return null;
  const big = moneyLabel(quote.outsideCents, bill.currency);
  return (
    <View>
      <Text role="strong">{bill.place.name ?? "A Mesita place"}</Text>
      {bill.place.id && openedId && bill.place.id !== openedId ? <Text role="small" tone="muted">Not the place you opened</Text> : null}
      <Text role="title">Pay this to waiter, in cash or card</Text>
      <View style={styles.amount}>
        <Text role="title" tone="onPay">{big}</Text>
      </View>
      <Button label="Why?" kind="secondary" onPress={onWhy} />
    </View>
  );
}

function Handshake({ you, waiter }: { you: boolean; waiter: boolean }) {
  return (
    <View style={styles.handshake}>
      <Text role="strong">{you ? "You · Ready" : "You · Waiting"}</Text>
      <Text role="strong">{waiter ? "Waiter · Ready" : "Waiter · Waiting"}</Text>
    </View>
  );
}

function Why({ open, bill, onClose }: { open: boolean; bill: GuestBill | null; onClose: () => void }) {
  const quote = bill?.quote;
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheet}>
        <Text role="title">Why?</Text>
        {bill && quote ? (
          <View style={styles.lines}>
            <Line label="Bill" value={moneyLabel(bill.billCents ?? 0, bill.currency)} />
            {quote.creditCents > 0 ? <Line label="Your credits" value={`−${moneyLabel(quote.creditCents, bill.currency)}`} /> : null}
            {bill.tipCents > 0 ? <Line label={bill.billCents ? `Tip · ${Math.round((bill.tipCents * 100) / bill.billCents)}%` : "Tip"} value={moneyLabel(bill.tipCents, bill.currency)} /> : null}
            {/* No cashback line: cashback is off in the MVP (MESITA-5145). */}
          </View>
        ) : null}
        <Button label="Close" kind="secondary" onPress={onClose} />
      </View>
    </Modal>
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
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onKeep}>
      <View style={styles.sheet}>
        <Text role="title">Cancel this ticket?</Text>
        <Text role="body" tone="muted">{`It ends for you and the waiter.${accepted ? " Your held credits come back to your Wallet." : ""}`}</Text>
        <Button label="Keep ticket" kind="secondary" onPress={onKeep} />
        <Button label="Cancel ticket" kind="danger" busy={busy} disabled={busy} onPress={onCancel} />
      </View>
    </Modal>
  );
}

/** The four steps (the web's StepStrip): QR · Bill · Payment · Receipt. */
const STEPS = ["QR", "Bill", "Payment", "Receipt"] as const;
function Steps({ at }: { at: number }) {
  return (
    <View style={styles.steps} accessibilityLabel={`Step ${at} of ${STEPS.length}: ${STEPS[at - 1]}`}>
      {STEPS.map((name, i) => (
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
  clock: { textAlign: "center" },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.lg },
  sheet: { flex: 1, backgroundColor: colors.paper, padding: space.lg, gap: space.md },
  lines: { gap: space.sm },
  line: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
});
