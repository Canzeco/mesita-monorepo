"use client";

// BIDS, the live page (MESITA-6781, Pato's canvas 2026-12-11; one page with
// the history until then, MESITA-6544). The menu's first row: the bids guests
// are sending now, then How it works. Ended bids and the numbers are
// Activity › Bids (past-bids).
//
//   A live bid: the guest and how many places compete · the clock and its bar
//   · Guest pays · the falling bonus (wine) · You receive now (green) · You
//   owe (red) · Accept. One table from `xl`; one block per bid below.
//   Foot: the credit room, "MX$12,000 of MX$18,000 credits available", and
//   See past bids.
//
// Every figure is the server's. The live list reads again every 5 s (scope
// "live", lib/use-live-bids) while the tab is visible, never during an
// Accept; the page reads the ended bids again when one leaves the live list or
// after an Accept, so its ticket can open. The countdowns tick each second
// from the last read. Accept is greyed for an editor with "Only the owner can
// accept." (MESITA-6771: business-bid-accept is owner or staff, and
// business-bid-list answers can_accept for the caller; the clock still runs,
// so an editor can call the owner), and off with "Not enough credit
// available" when the credit does not fit the room. A bid's ticket opens at ?open=<bidId>, the one bid
// deep link (MESITA-6545's push opens the same).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Trans } from "react-i18next";
import { MonitorCard, MonitorEmpty } from "@/components/place-manage/MonitorList";
import { useOpenRow } from "@/components/place-manage/RowModal";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { CARD_TITLE_CLASS, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { acceptBid, getBids, type PlaceBid, type PlaceBids } from "@/lib/api/bids";
import { BIDS_PAGE_POLL_MS, bidMoney, clockLabel, guestName, pctLabel, secondsLeftNow } from "@/lib/bids";
import { placeTabHref } from "@/lib/routes";
import { useLiveBids } from "@/lib/use-live-bids";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { ACCEPT_BUTTON, AcceptDialog, type AcceptState } from "./AcceptDialog";
import { BidTicket } from "./BidTicket";
import { BidGuest, GREEN, RED } from "./parts";

const CELL = "px-3 py-8 align-middle first:pl-6 last:pr-6";
const HEAD = "px-3 py-3 text-left text-ds-footnote font-medium whitespace-nowrap first:pl-6 last:pr-6";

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
function Figure({ value, sub, ink }: { value: React.ReactNode; sub: string; ink?: string }) {
  return (
    <span className="flex flex-col gap-2">
      <span className={cn("text-ds-title-2 leading-tight font-bold tracking-tight whitespace-nowrap tabular-nums", ink)}>{value}</span>
      <span className="text-muted-foreground text-ds-footnote font-medium tabular-nums">{sub}</span>
    </span>
  );
}

export function BidsPanel({ placeId, initial, canAccept }: { placeId: string; initial: PlaceBids; canAccept: boolean }) {
  const t = useT();
  const now = useNow();
  const [full, setFull] = useState(initial);
  // The server's answer for this caller wins; the page's own read of the
  // role covers a server that does not say yet.
  const mayAccept = full.can_accept ?? canAccept;
  const [accepting, setAccepting] = useState<{ id: string; state: AcceptState } | null>(null);
  const [firstRead] = useState(() => ({ data: { currency: initial.currency, place_credit: initial.place_credit, live: initial.live }, readAt: Date.now() }));
  const polled = useLiveBids({
    placeId,
    enabled: true,
    intervalMs: BIDS_PAGE_POLL_MS,
    paused: accepting?.state.kind === "submitting",
    initial: firstRead,
  });
  const live = polled.data?.live ?? full.live;
  const credit = polled.data?.place_credit ?? full.place_credit;
  const readAt = polled.readAt || firstRead.readAt;
  const { openId, open, close } = useOpenRow();

  /** The ended bids again, so a bid that just left the live list has a ticket. */
  const reload = useCallback(async () => {
    // A failed read (network, transport) keeps the page as it is; it never
    // throws, so whatever waits on it still runs.
    const r = await getBids(placeId, null, null).catch(() => null);
    if (!r?.ok) return;
    setFull(r.data);
  }, [placeId]);

  // A bid that leaves the live list (accepted, taken, expired, cancelled)
  // is ended: read the page again. While a window is open on it,
  // the window closes; the ticket opens when this place won it.
  const liveIds = useMemo(() => live.map((b) => b.id).join(","), [live]);
  const lastIds = useRef(liveIds);
  const acceptingRef = useRef(accepting);
  useEffect(() => {
    acceptingRef.current = accepting;
  }, [accepting]);
  useEffect(() => {
    if (lastIds.current === liveIds) return;
    const gone = lastIds.current.split(",").filter((id) => id && !liveIds.split(",").includes(id));
    lastIds.current = liveIds;
    if (gone.length === 0) return;
    void reload().finally(() => {
      const a = acceptingRef.current;
      if (a && gone.includes(a.id)) {
        setAccepting(null);
        if (a.state.kind === "processing" || a.state.kind === "unknown") open(a.id);
      }
    });
  }, [liveIds, reload, open]);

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

  const openBid = openId ? ([...live, ...full.history].find((b) => b.id === openId) ?? null) : null;
  const acceptBidRow = accepting ? (live.find((b) => b.id === accepting.id) ?? null) : null;
  const left = (b: PlaceBid) => secondsLeftNow(b, readAt, now);
  const cur = polled.data?.currency ?? full.currency ?? live[0]?.currency ?? full.history[0]?.currency ?? "mxn";

  const guest = (b: PlaceBid) => (
    <button type="button" onClick={() => open(b.id)} className={cn("-m-1 max-w-full rounded-lg p-1 text-left", FOCUS_RING_CLASS)}>
      <BidGuest bid={b} size={48} sub={<StatusBox color="amber" label={t("bids.competing", { count: b.places_count })} />} />
    </button>
  );
  const clock = (b: PlaceBid, wide = false) => {
    const s = left(b);
    const whole = (Date.parse(b.expires_at) - Date.parse(b.created_at)) / 1000;
    return (
      <span className="flex flex-col gap-2">
        {s > 0 ? (
          <span role="timer" aria-label={t("bids.clockLabel", { time: clockLabel(s) })} className={cn("leading-none font-bold tracking-tight tabular-nums", wide ? "text-ds-large-title" : "text-ds-title-1")}>
            {clockLabel(s)}
          </span>
        ) : (
          <span className="text-muted-foreground font-semibold">{t("bids.timeUp")}</span>
        )}
        <span aria-hidden className={cn("block h-1.5 overflow-hidden rounded-full bg-ds-fill", wide ? "w-full" : "w-24")}>
          <span className="bg-wine block h-full rounded-full transition-[width] duration-1000 ease-linear" style={{ width: `${whole > 0 ? Math.min(100, (s / whole) * 100) : 0}%` }} />
        </span>
      </span>
    );
  };
  const pays = (b: PlaceBid) => <Figure value={bidMoney(b.amount_cents, b.currency)} sub={t("bids.upFront")} />;
  const bonus = (b: PlaceBid) => (
    <Figure value={pctLabel(b.bonus_bps)} sub={`${bidMoney(b.bonus_cents, b.currency)} · ${t(b.bonus_bps <= b.floor_bps ? "bids.lowest" : "bids.falling")}`} ink="text-wine" />
  );
  const receive = (b: PlaceBid) => <Figure value={bidMoney(b.place_cents, b.currency)} sub={t((b.fee_cents ?? 0) > 0 ? "bids.afterFee" : "bids.afterNoFee")} ink={GREEN} />;
  const owe = (b: PlaceBid) => <Figure value={bidMoney(b.credit_cents, b.currency)} sub={t("bids.fromMenu")} ink={RED} />;
  const accept = (b: PlaceBid, wide = false) => {
    return (
      <span className={cn("flex flex-col gap-2", wide ? "items-stretch" : "items-end")}>
        <button
          type="button"
          disabled={!mayAccept || b.fits === false || left(b) <= 0 || accepting !== null}
          aria-describedby={mayAccept ? undefined : `owner-only-${b.id}`}
          onClick={() => setAccepting({ id: b.id, state: { kind: "idle" } })}
          className={cn(ACCEPT_BUTTON, FOCUS_RING_CLASS, "h-14 min-w-28 text-ds-callout")}
          aria-label={t("bids.label.acceptSBidOf", { guest: guestName(b.guest), amount: bidMoney(b.amount_cents, b.currency) })}
        >
          {t("bids.label.accept")}
        </button>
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

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {polled.stale || polled.off ? (
        <p role="status" className="text-muted-foreground text-ds-subhead">
          {t("bids.stale")}
        </p>
      ) : null}

      <MonitorCard>
        <div className="px-4 pt-5 pb-4 sm:px-6 sm:pt-5">
          <h2 className={CARD_TITLE_CLASS}>
            {t("bids.label.liveBids")}{" "}<span className="text-muted-foreground ml-1 font-sans text-ds-subhead font-medium tabular-nums">{live.length}</span>
          </h2>
          <p className="text-muted-foreground mt-1 text-ds-subhead">
            <Trans i18nKey="bids.payBack" components={{ b: <strong className={RED} /> }} />
          </p>
        </div>
        {live.length === 0 ? (
          <MonitorEmpty text={t("bids.liveEmpty")} />
        ) : (
          <>
            {/* Below xl: one block per live bid. */}
            <ul className="divide-hairline border-hairline divide-y border-t xl:hidden">
              {live.map((b) => (
                <li key={b.id} className="flex flex-col gap-5 px-4 py-6 sm:px-6">
                  {guest(b)}
                  {clock(b, true)}
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
                    {([[t("bids.label.guestPays"), pays], [t("bids.label.bonusFalling"), bonus], [t("bids.label.youReceiveNow"), receive], [t("bids.label.youOwe"), owe]] as const).map(([label, draw]) => (
                      <div key={label} className="flex flex-col gap-2">
                        <dt className="text-muted-foreground text-ds-footnote">{label}</dt>
                        <dd>{draw(b)}</dd>
                      </div>
                    ))}
                  </dl>
                  {accept(b, true)}
                </li>
              ))}
            </ul>
            {/* From xl: the table. */}
            <table className="hidden w-full border-collapse xl:table">
              <thead className="bg-thead border-hairline text-muted-foreground border-t">
                <tr>
                  {[t("common.label.guest"), t("bids.label.timeLeft"), t("bids.label.guestPays"), t("bids.label.bonusFalling"), t("bids.label.youReceiveNow"), t("bids.label.youOwe")].map((h) => (
                    <th key={h} scope="col" className={HEAD}>
                      {h}
                    </th>
                  ))}
                  <th scope="col" className={HEAD}>
                    <span className="sr-only">{t("bids.label.accept")}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-hairline border-hairline divide-y border-t">
                {live.map((b) => (
                  <tr key={b.id}>
                    <th scope="row" className={cn(CELL, "text-left font-normal")}>
                      {guest(b)}
                    </th>
                    {[clock(b), pays(b), bonus(b), receive(b), owe(b), accept(b)].map((c, i) => (
                      <td key={i} className={CELL}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <div className="border-hairline flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-6 sm:py-4">
          <p className="text-muted-foreground text-ds-footnote tabular-nums">
            {credit ? t("bids.creditAvailable", { available: bidMoney(credit.available_cents, cur), limit: bidMoney(credit.limit_cents, cur) }) : null}
          </p>
          <Link href={placeTabHref(placeId, "past-bids")} className={QUIET_PILL_CLASS}>
            {t("bids.label.seePastBids")}
          </Link>
        </div>
      </MonitorCard>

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
                <p className="text-muted-foreground mt-1 text-ds-subhead leading-normal">{t(`bids.how${n}Body`)}</p>
              </div>
            </li>
          ))}
        </ol>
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
      {openBid && !accepting ? <BidTicket bid={openBid} secondsLeft={openBid.status === "live" ? left(openBid) : null} onClose={close} /> : null}
    </div>
  );
}
