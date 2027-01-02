"use client";

// THE LIVE BIDS, on top of Activity › Bids (MESITA-7738; a page and a menu row
// of their own from MESITA-6781 on; the fixed bid, MESITA-7662).
//
//   A live bid, one block at every width: the guest, and under their name
//   who they are to this place (MESITA-7776: Instagram · Visits here ·
//   Spent here, always the three, only for those who can accept) · the clock and its bar ·
//   "Small Bid · +30% bonus" · Guest pays · You receive now (green) · You
//   owe (red) · Bid limit after this · Not now and Accept.
//   Foot: the credit room and the bids left of each size.
//
// A bid is a Small Bid or a Big Bid with a fixed bonus, sent to two or more
// places; each answers Accept or Not now, and the first to accept gets it.
// Every figure is the server's. The live list reads again every 5 s (scope
// "live", lib/use-live-bids) while the tab is visible, never during an
// Accept; when a bid leaves it, the latest ended bids are read again, so its
// ticket can open, and the page under this card (`onEnded`). The countdowns
// tick each second from the last read. Both buttons are greyed for a viewer
// with "Viewers can't accept." (business-bid-list answers can_accept for the
// caller; the clock still runs, so a viewer can call the owner), and Accept is
// off with "Not enough credit available" when the credit does not fit the
// room. Not now (business-bid-decline) needs no window: the bid leaves the
// list. This card draws every bid's ticket on the page, a live one's or a row
// of the list below (`rows`): one ?open=<bidId>, one ticket. The team's push
// opens the same. While Bid Credits is off (`on` false, MESITA-8235) the card is
// not drawn and nothing polls: only the tickets open.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trans } from "react-i18next";
import { count } from "@/components/place-manage/AnalyticsCard";
import { MonitorCard, MonitorEmpty } from "@/components/place-manage/MonitorFrame";
import { CARD_TITLE_CLASS, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { acceptBid, declineBid, getBids, type PlaceBid, type PlaceBids } from "@/lib/api/bids";
import { BID_BONUS_HOURS, BIDS_PAGE_POLL_MS, bidMoney, clockLabel, guestName, pctLabel, secondsLeftNow, sizeKey } from "@/lib/bids";
import { useLiveBids } from "@/lib/use-live-bids";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { ACCEPT_BUTTON, AcceptDialog, type AcceptState } from "./AcceptDialog";
import { BidTicket } from "./BidTicket";
import { BidGuest, BidWho, GREEN, RED } from "./parts";

/** A second-by-second clock for the countdowns. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** One figure and the quiet line that says what it is. */
function Figure({ value, sub, ink }: { value: React.ReactNode; sub?: string; ink?: string }) {
  return (
    <span className="flex flex-col gap-2">
      <span className={cn("text-ds-title-2 leading-tight font-bold tracking-tight whitespace-nowrap tabular-nums", ink)}>{value}</span>
      {sub ? <span className="text-muted-foreground text-ds-footnote font-medium tabular-nums">{sub}</span> : null}
    </span>
  );
}

export function LiveBids({
  placeId,
  initial,
  canAccept,
  on,
  rows,
  openId,
  open,
  close,
  onEnded,
}: {
  placeId: string;
  initial: PlaceBids;
  canAccept: boolean;
  /** The `bids` flag, as the server answered. */
  on: boolean;
  /** The ended bids the page lists, whose tickets open here too. */
  rows: PlaceBid[];
  openId: string | null;
  open: (id: string) => void;
  close: () => void;
  /** A bid left the live list: the page's numbers and list are old. */
  onEnded: () => void;
}) {
  const t = useT();
  const now = useNow();
  const [full, setFull] = useState(initial);
  // The server's answer for this caller wins; the page's own read of the
  // role covers a server that does not say yet.
  const mayAccept = full.can_accept ?? canAccept;
  const [accepting, setAccepting] = useState<{ id: string; state: AcceptState } | null>(null);
  // Not now: the bid whose answer is out, and the last refusal to show.
  const [declining, setDeclining] = useState<string | null>(null);
  const [declineError, setDeclineError] = useState<string | null>(null);
  const [firstRead] = useState(() => ({
    data: { currency: initial.currency, place_credit: initial.place_credit, live: initial.live, bids_left: initial.bids_left, life_min: initial.life_min },
    readAt: Date.now(),
  }));
  const polled = useLiveBids({
    placeId,
    enabled: on,
    intervalMs: BIDS_PAGE_POLL_MS,
    paused: accepting?.state.kind === "submitting",
    initial: firstRead,
  });
  const live = polled.data?.live ?? full.live;
  const credit = polled.data?.place_credit ?? full.place_credit;
  const bidsLeft = polled.data?.bids_left ?? full.bids_left;
  const lifeMin = polled.data?.life_min ?? full.life_min;
  const readAt = polled.readAt || firstRead.readAt;

  /** The ended bids again, so a bid that just left the live list has a ticket. */
  const reload = useCallback(async () => {
    // A failed read (network, transport) keeps the page as it is; it never
    // throws, so whatever waits on it still runs.
    const r = await getBids(placeId, null, null).catch(() => null);
    if (!r?.ok) return;
    setFull(r.data);
  }, [placeId]);

  // A linked bid the period leaves out (a team push tapped late): look for it
  // once among the latest ended ones, of any period.
  const known = !openId || [...live, ...full.history, ...rows].some((b) => b.id === openId);
  const lookedFor = useRef<string | null>(null);
  useEffect(() => {
    if (known || lookedFor.current === openId) return;
    lookedFor.current = openId;
    void reload();
  }, [known, openId, reload]);

  // A bid that leaves the live list (accepted, taken, expired, cancelled)
  // is ended: read the page again. While a window is open on it,
  // the window closes; the ticket opens when this place won it.
  const liveIds = useMemo(() => live.map((b) => b.id).join(","), [live]);
  const lastIds = useRef(liveIds);
  const acceptingRef = useRef(accepting);
  // The page's callbacks are new on every render; the effect below must not be.
  const page = useRef({ open, onEnded });
  useEffect(() => {
    acceptingRef.current = accepting;
    page.current = { open, onEnded };
  }, [accepting, open, onEnded]);
  useEffect(() => {
    if (lastIds.current === liveIds) return;
    const gone = lastIds.current.split(",").filter((id) => id && !liveIds.split(",").includes(id));
    lastIds.current = liveIds;
    if (gone.length === 0) return;
    page.current.onEnded();
    void reload().finally(() => {
      const a = acceptingRef.current;
      if (a && gone.includes(a.id)) {
        setAccepting(null);
        if (a.state.kind === "processing" || a.state.kind === "unknown") page.current.open(a.id);
      }
    });
  }, [liveIds, reload]);

  async function onAccept(bid: PlaceBid) {
    setAccepting({ id: bid.id, state: { kind: "submitting" } });
    let answer: Awaited<ReturnType<typeof acceptBid>>;
    try {
      answer = await acceptBid(placeId, bid.id);
    } catch {
      answer = { outcome: "unknown" };
    }
    if (answer.outcome === "accepted") {
      setAccepting(null);
      await Promise.all([reload(), polled.refresh()]);
      open(bid.id);
      return;
    }
    if (answer.outcome === "processing") {
      setAccepting({ id: bid.id, state: { kind: "processing", message: answer.message || t("bids.processing") } });
    } else if (answer.outcome === "unknown") {
      setAccepting({ id: bid.id, state: { kind: "unknown" } });
    } else if (answer.status === 404) {
      setAccepting(null);
    } else {
      setAccepting({ id: bid.id, state: { kind: "refused", message: answer.message } });
    }
    void polled.refresh();
    void reload();
  }

  /** Not now: final for this place on this bid. One press is one request;
   *  the bid leaves the list on the next read, and a 404 only reads again. */
  async function onDecline(bid: PlaceBid) {
    setDeclining(bid.id);
    setDeclineError(null);
    let answer: Awaited<ReturnType<typeof declineBid>>;
    try {
      answer = await declineBid(placeId, bid.id);
    } catch {
      answer = { outcome: "failed" };
    }
    if (answer.outcome === "refused") setDeclineError(answer.message);
    else if (answer.outcome === "failed") setDeclineError(t("bids.declineFailed"));
    await Promise.all([polled.refresh(), reload()]);
    setDeclining(null);
  }

  const openBid = openId ? ([...live, ...full.history, ...rows].find((b) => b.id === openId) ?? null) : null;
  const acceptBidRow = accepting ? (live.find((b) => b.id === accepting.id) ?? null) : null;
  const left = (b: PlaceBid) => secondsLeftNow(b, readAt, now);
  const cur = polled.data?.currency ?? full.currency ?? live[0]?.currency ?? full.history[0]?.currency ?? "mxn";

  const guest = (b: PlaceBid) => (
    <button type="button" onClick={() => open(b.id)} className={cn("-m-1 max-w-full min-w-0 rounded-lg p-1 text-left", FOCUS_RING_CLASS)}>
      <BidGuest
        bid={b}
        size={48}
        sub={<span className="text-ds-bid-credits-ink text-ds-footnote font-semibold">{t("bids.sizeBonus", { size: t(sizeKey(b.size)), pct: pctLabel(b.bonus_bps) })}</span>}
      />
    </button>
  );
  const clock = (b: PlaceBid) => {
    const s = left(b);
    const whole = (Date.parse(b.expires_at) - Date.parse(b.created_at)) / 1000;
    return (
      <span className="flex w-full flex-col gap-2 sm:w-40 sm:items-end">
        {s > 0 ? (
          <span role="timer" aria-label={t("bids.clockLabel", { time: clockLabel(s) })} className="text-ds-large-title leading-none font-bold tracking-tight tabular-nums">
            {clockLabel(s)}
          </span>
        ) : (
          <span className="text-muted-foreground font-semibold">{t("bids.timeUp")}</span>
        )}
        <span aria-hidden className="block h-1.5 w-full overflow-hidden rounded-full bg-ds-fill">
          <span className="bg-wine block h-full rounded-full transition-[width] duration-1000 ease-linear" style={{ width: `${whole > 0 ? Math.min(100, (s / whole) * 100) : 0}%` }} />
        </span>
      </span>
    );
  };
  /** The bid's figures: what the guest pays, what the place receives now and
   *  owes, and the bids of this size it has left after this one. */
  const figures = (b: PlaceBid): Array<[string, React.ReactNode]> => [
    [t("bids.label.guestPays"), <Figure key="pays" value={bidMoney(b.amount_cents, b.currency)} sub={t("bids.upFront")} />],
    [t("bids.label.youReceiveNow"), <Figure key="receive" value={bidMoney(b.place_cents, b.currency)} sub={t((b.fee_cents ?? 0) > 0 ? "bids.afterFee" : "bids.afterNoFee")} ink={GREEN} />],
    [t("bids.label.youOwe"), <Figure key="owe" value={bidMoney(b.credit_cents, b.currency)} sub={t("bids.foodHere")} ink={RED} />],
    ...(typeof b.bids_left_after === "number" && b.size
      ? ([[t("bids.leftAfter"), <Figure key="left" value={t(b.size === "small" ? "bids.leftSmall" : "bids.leftBig", { count: b.bids_left_after })} />]] as Array<[string, React.ReactNode]>)
      : []),
  ];
  const answer = (b: PlaceBid) => {
    const over = left(b) <= 0;
    const waiting = accepting !== null || declining !== null;
    return (
      <span className="flex flex-col gap-2">
        <span className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!mayAccept || over || waiting}
            aria-describedby={mayAccept ? undefined : `owner-only-${b.id}`}
            onClick={() => void onDecline(b)}
            className={cn(QUIET_PILL_CLASS, "h-14 min-w-28 flex-1 justify-center text-ds-callout disabled:opacity-50 sm:flex-none")}
          >
            {t("bids.label.notNow")}
          </button>
          <button
            type="button"
            disabled={!mayAccept || b.fits === false || over || waiting}
            aria-describedby={mayAccept ? undefined : `owner-only-${b.id}`}
            onClick={() => setAccepting({ id: b.id, state: { kind: "idle" } })}
            className={cn(ACCEPT_BUTTON, FOCUS_RING_CLASS, "h-14 min-w-28 flex-[2] text-ds-callout sm:flex-none")}
            aria-label={t("bids.label.acceptSBidOf", { guest: guestName(b.guest), amount: bidMoney(b.amount_cents, b.currency) })}
          >
            {t("bids.label.accept")}
          </button>
        </span>
        {!mayAccept ? (
          <span id={`owner-only-${b.id}`} className="text-muted-foreground text-ds-caption-1 font-semibold">
            {t("bids.ownerOnly")}
          </span>
        ) : b.fits === false ? (
          <span className={cn(RED, "text-ds-caption-1 font-semibold")}>{t("bids.notEnough")}</span>
        ) : null}
      </span>
    );
  };

  const ticket = openBid && !accepting ? <BidTicket bid={openBid} secondsLeft={openBid.status === "live" ? left(openBid) : null} onClose={close} /> : null;
  if (!on) return ticket;

  return (
    <>
      {polled.stale || polled.off ? (
        <p role="status" className="text-muted-foreground text-ds-subhead">
          {t("bids.stale")}
        </p>
      ) : null}
      {/* A refused Not now (another place took it, time ran out…): the
          server's sentence, shown as answered; the bid may have left the list. */}
      {declineError ? (
        <p role="alert" className="bg-status-red text-status-red-foreground rounded-lg px-3 py-2 text-ds-subhead">
          {declineError}
        </p>
      ) : null}

      <MonitorCard>
        <div className="px-4 pt-5 pb-4 sm:px-6 sm:pt-5">
          <h2 className={CARD_TITLE_CLASS}>
            {t("bids.label.liveBids")}{" "}<span className="text-muted-foreground ml-1 font-sans text-ds-subhead font-medium tabular-nums">{live.length}</span>
          </h2>
          <p className="text-muted-foreground mt-1 text-ds-subhead">
            {lifeMin ? t("bids.intro", { count: lifeMin }) : t("bids.introNoTime")} <Trans i18nKey="bids.payBack" components={{ b: <strong className={RED} /> }} />
          </p>
        </div>
        {live.length === 0 ? (
          <MonitorEmpty text={t("bids.liveEmpty")} />
        ) : (
          <ul className="divide-hairline border-hairline divide-y border-t">
            {live.map((b) => (
              <li key={b.id} className="flex flex-col gap-5 px-4 py-6 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  {guest(b)}
                  {/* MESITA-7776: who is bidding, for those who can accept:
                      under the name on a phone, a row under the clock from sm. */}
                  <BidWho bid={b} canAccept={mayAccept} className="w-full sm:order-last" />
                  {clock(b)}
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
                  {figures(b).map(([label, figure]) => (
                    <div key={label} className="flex flex-col gap-2">
                      <dt className="text-muted-foreground text-ds-footnote">{label}</dt>
                      <dd>{figure}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-muted-foreground text-ds-footnote">
                  {t("bids.sentTo", { count: b.places_count })} {t("bids.closesItself")}
                </p>
                {answer(b)}
              </li>
            ))}
          </ul>
        )}
        <div className="border-hairline border-t px-4 py-3 sm:px-6 sm:py-4">
          <p className="text-muted-foreground text-ds-footnote tabular-nums">
            {[
              credit ? t("bids.creditAvailable", { available: bidMoney(credit.available_cents, cur), limit: bidMoney(credit.limit_cents, cur) }) : null,
              bidsLeft ? t("bids.bidsLeft", { small: count(bidsLeft.small), big: count(bidsLeft.big) }) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </MonitorCard>

      {accepting && acceptBidRow ? (
        <AcceptDialog
          key={accepting.id}
          bid={acceptBidRow}
          secondsLeft={left(acceptBidRow)}
          state={accepting.state}
          onAccept={() => void onAccept(acceptBidRow)}
          onClose={() => {
            if (accepting.state.kind !== "submitting") setAccepting(null);
          }}
        />
      ) : null}
      {ticket}
    </>
  );
}

/** How a bid works, in four steps: the page's last card. */
export function HowBidsWork() {
  const t = useT();
  return (
    <MonitorCard>
      <h2 className={cn(CARD_TITLE_CLASS, "px-4 pt-5 pb-4 sm:px-6 sm:pt-5")}>{t("bids.label.howItWorks")}</h2>
      <ol className="grid gap-5 px-4 pb-5 sm:grid-cols-2 sm:gap-6 sm:px-6 sm:pb-6 xl:grid-cols-4">
        {([1, 2, 3, 4] as const).map((n) => (
          <li key={n} className="flex gap-3 sm:flex-col">
            <span aria-hidden className="bg-wine-soft text-wine grid size-8 shrink-0 place-items-center rounded-full text-ds-subhead font-bold">
              {n}
            </span>
            <div>
              <h3 className="font-sans text-ds-callout leading-tight font-bold">{t(`bids.how${n}Title`)}</h3>
              <p className="text-muted-foreground mt-1 text-ds-subhead leading-normal">{t(`bids.how${n}Body`, { count: BID_BONUS_HOURS })}</p>
            </div>
          </li>
        ))}
      </ol>
    </MonitorCard>
  );
}
