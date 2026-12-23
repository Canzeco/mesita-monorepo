import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useErrorCopy } from "@/lib/error-copy";
import { businessColors as colors, radius, space } from "@/theme";

import { useFramePlace } from "../access/queries";
import type { BusinessT } from "../access/words";
import { Bold } from "../components/bold";
import { FreeRow, PlainCard } from "../components/settings-card";
import { count } from "../monitor/model";
import { AcceptSheet, type AcceptState } from "./accept-sheet";
import { acceptPlaceBid, BID_BONUS_HOURS, bidsKeys, BIDS_PAGE_POLL_MS, declinePlaceBid, readPlaceBids, secondsLeftNow, useLiveBids, type PlaceBid } from "./api";
import { BidTicketSheet } from "./bid-ticket-sheet";
import { LiveBidBlock } from "./live-bid-block";

// THE LIVE BIDS, on top of Activity › Bids (MESITA-7738, the web's LiveBids; a
// page and a menu row of their own from MESITA-6782 on; the fixed bid,
// MESITA-7662): the bids guests are sending now, each with its clock, its
// figures and Not now · Accept (greyed for a viewer). A bid is a Small Bid or
// a Big Bid with a fixed bonus, sent to two or more places; the first to
// accept gets it. The live list is read every 5 s while the screen is open and
// the app in front, never while an Accept is out; when a bid leaves it, the
// latest ended bids are read again, so its ticket can open, and the page under
// this card (`onEnded`). This card draws every bid's ticket on the page, a
// live one's or a row of the list below (`rows`). Every figure is the
// server's (business-bid-list).

const money = (c: number, cur: string) => moneyLabel(c, cur.toUpperCase());

/** The clock: now, every second. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function LiveBids({
  placeId,
  t,
  lng,
  rows,
  openId,
  setOpenId,
  onEnded,
}: {
  placeId: string;
  t: BusinessT;
  lng: string;
  /** The ended bids the page lists, whose tickets open here too. */
  rows: PlaceBid[];
  openId: string | null;
  setOpenId: (id: string | null) => void;
  /** A bid left the live list: the page's numbers and list are old. */
  onEnded: () => void;
}) {
  const { guestId } = useSession();
  const role = useFramePlace(placeId).data?.role ?? null;
  // Owners and editors accept; a viewer sees Accept greyed (MESITA-6944).
  const canAccept = role === "owner" || role === "editor" || role === "superadmin";
  const now = useNow();

  // The live list, and the latest ended bids so a bid that just left has its ticket.
  const full = useQuery({ queryKey: [...bidsKeys.full(guestId, placeId), null], queryFn: ({ signal }) => readPlaceBids(placeId, null, signal) });
  const said = useErrorCopy(full.error);
  const [accepting, setAccepting] = useState<{ id: string; state: AcceptState } | null>(null);
  // Not now: the bid whose answer is out, and the last refusal to show.
  const [declining, setDeclining] = useState<string | null>(null);
  const [declineError, setDeclineError] = useState<string | null>(null);
  const polled = useLiveBids(placeId, {
    enabled: full.data != null,
    intervalMs: BIDS_PAGE_POLL_MS,
    paused: accepting?.state.kind === "submitting",
    needFocus: true,
  });

  const data = full.data ?? null;
  // The newer of the two reads owns the live list.
  const fromPoll = polled.data && data && polled.data.readAt > data.readAt ? polled.data : null;
  const live = fromPoll?.live ?? data?.live ?? [];
  const credit = fromPoll?.place_credit ?? data?.place_credit ?? null;
  const bidsLeft = fromPoll?.bids_left ?? data?.bids_left ?? null;
  const lifeMin = fromPoll?.life_min ?? data?.life_min ?? null;
  const readAt = fromPoll?.readAt ?? data?.readAt ?? now;
  const left = (b: PlaceBid) => secondsLeftNow(b, readAt, now);

  // A bid that leaves the live list is ended: read the page again.
  // An Accept still in doubt on it closes; the ticket opens.
  const liveIds = live.map((b) => b.id).join(",");
  const lastIds = useRef(liveIds);
  const acceptingRef = useRef(accepting);
  // The page's callbacks are new on every render; the effect below must not be.
  const page = useRef({ setOpenId, onEnded });
  useEffect(() => {
    acceptingRef.current = accepting;
    page.current = { setOpenId, onEnded };
  }, [accepting, setOpenId, onEnded]);
  const refetchFull = full.refetch;
  useEffect(() => {
    if (lastIds.current === liveIds) return;
    const gone = lastIds.current.split(",").filter((id) => id && !liveIds.split(",").includes(id));
    lastIds.current = liveIds;
    if (gone.length === 0) return;
    page.current.onEnded();
    void refetchFull().then(() => {
      const a = acceptingRef.current;
      if (a && gone.includes(a.id)) {
        setAccepting(null);
        if (a.state.kind === "processing" || a.state.kind === "unknown") page.current.setOpenId(a.id);
      }
    });
  }, [liveIds, refetchFull]);

  async function onAccept(bid: PlaceBid) {
    setAccepting({ id: bid.id, state: { kind: "submitting" } });
    const answer = await acceptPlaceBid(placeId, bid.id);
    if (answer.outcome === "accepted") {
      setAccepting(null);
      await Promise.all([refetchFull(), polled.refetch()]);
      setOpenId(bid.id);
      return;
    }
    if (answer.outcome === "processing") setAccepting({ id: bid.id, state: { kind: "processing", message: answer.message || t("bids.processing") } });
    else if (answer.outcome === "unknown") setAccepting({ id: bid.id, state: { kind: "unknown" } });
    else if (answer.status === 404) setAccepting(null);
    else setAccepting({ id: bid.id, state: { kind: "refused", message: answer.message } });
    void polled.refetch();
    void refetchFull();
  }

  /** Not now: final for this place on this bid. One press is one request;
   *  the bid leaves the list on the next read, and a 404 only reads again. */
  async function onDecline(bid: PlaceBid) {
    setDeclining(bid.id);
    setDeclineError(null);
    const answer = await declinePlaceBid(placeId, bid.id);
    if (answer.outcome === "refused") setDeclineError(answer.message);
    else if (answer.outcome === "failed") setDeclineError(t("bids.declineFailed"));
    await Promise.all([polled.refetch(), refetchFull()]);
    setDeclining(null);
  }

  const history = data?.history ?? [];
  const cur = data?.currency ?? live[0]?.currency ?? history[0]?.currency ?? "mxn";
  const openBid = openId ? ([...live, ...history, ...rows].find((b) => b.id === openId) ?? null) : null;
  const acceptRow = accepting ? (live.find((b) => b.id === accepting.id) ?? null) : null;

  if (full.isPending) return <Skeleton style={styles.bone} />;
  // Null: the server said bids are off, and the page goes to Customers.
  if (!data && !full.error) return null;
  if (!data) return <ErrorState title={t("monitor.failedTitle")} message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void refetchFull()} />;
  return (
    <>
      {polled.isError ? (
        <Text role="small" tone="muted" accessibilityLiveRegion="polite">
          {t("bids.stale")}
        </Text>
      ) : null}

      {/* A refused Not now (another place took it, time ran out…): the
          server's sentence, shown as answered. */}
      {declineError ? (
        <Text role="small" tone="statusRedInk" accessibilityLiveRegion="assertive">
          {declineError}
        </Text>
      ) : null}

      <PlainCard title="Live bids" count={String(live.length)} sub={<Bold role="small" base="muted" tone="statusRedInk" text={`${lifeMin ? t("bids.intro", { count: lifeMin }) : t("bids.introNoTime")} ${t("bids.payBack")}`} />}>
        {live.length === 0 ? (
          <FreeRow style={styles.empty}>
            <Text role="small" tone="muted" style={styles.center}>
              {t("bids.liveEmpty")}
            </Text>
          </FreeRow>
        ) : (
          live.map((b) => (
            <LiveBidBlock
              key={b.id}
              bid={b}
              secondsLeft={left(b)}
              canAccept={canAccept}
              busy={accepting !== null || declining !== null}
              t={t}
              onAccept={() => setAccepting({ id: b.id, state: { kind: "idle" } })}
              onDecline={() => void onDecline(b)}
              onOpen={() => setOpenId(b.id)}
            />
          ))
        )}
        <FreeRow style={styles.foot}>
          {credit || bidsLeft ? (
            <Text role="voucherNote" tone="muted" style={styles.credit}>
              {[
                credit ? t("bids.creditAvailable", { available: money(credit.available_cents, cur), limit: money(credit.limit_cents, cur) }) : null,
                bidsLeft ? t("bids.bidsLeft", { small: count(bidsLeft.small), big: count(bidsLeft.big) }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          ) : null}
        </FreeRow>
      </PlainCard>

      {accepting ? (
        <AcceptSheet
          bid={acceptRow}
          secondsLeft={acceptRow ? left(acceptRow) : 0}
          state={accepting.state}
          t={t}
          onAccept={() => (acceptRow ? void onAccept(acceptRow) : undefined)}
          onClose={() => setAccepting(null)}
        />
      ) : null}
      {openBid && !accepting ? <BidTicketSheet bid={openBid} secondsLeft={openBid.status === "live" ? left(openBid) : null} t={t} lng={lng} onClose={() => setOpenId(null)} /> : null}
    </>
  );
}

/** How a bid works, in four steps: the page's last card. */
export function HowBidsWork({ t }: { t: BusinessT }) {
  return (
    <PlainCard title="How it works">
      <View style={styles.how}>
        {([1, 2, 3, 4] as const).map((n) => (
          <View key={n} style={styles.step}>
            <View style={styles.number}>
              <Text role="label" tone="business" style={styles.bold}>
                {n}
              </Text>
            </View>
            <View style={styles.words}>
              <Text role="strong" style={styles.bold}>
                {t(`bids.how${n}Title`)}
              </Text>
              <Text role="small" tone="muted">
                {t(`bids.how${n}Body`, { count: BID_BONUS_HOURS })}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  bone: { height: 200, borderRadius: radius["2xl"] },
  empty: { paddingVertical: space.xxl },
  center: { textAlign: "center" },
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md },
  credit: { flexShrink: 1, fontVariant: ["tabular-nums"] },
  how: { gap: 18, paddingHorizontal: space.lg, paddingBottom: 20 },
  step: { flexDirection: "row", gap: space.md },
  number: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.wineSoft },
  words: { flex: 1, minWidth: 0, gap: space.xs },
  bold: { fontWeight: "700" },
});
