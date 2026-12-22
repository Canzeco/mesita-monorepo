import { useQuery } from "@tanstack/react-query";
import { Redirect, useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, radius, space } from "@/theme";

import { placeHref, TAB_META } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT } from "../access/words";
import { AcceptSheet, type AcceptState } from "../bids/accept-sheet";
import { acceptPlaceBid, BID_BONUS_HOURS, bidsKeys, BIDS_PAGE_POLL_MS, declinePlaceBid, readPlaceBids, secondsLeftNow, useLiveBids, type PlaceBid } from "../bids/api";
import { BidTicketSheet } from "../bids/bid-ticket-sheet";
import { LiveBidBlock } from "../bids/live-bid-block";
import { Bold } from "../components/bold";
import { count } from "../monitor/model";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard } from "../components/settings-card";

// BIDS ON A PHONE (MESITA-6782, the web's places/[id]/bids; the fixed bid,
// MESITA-7662): the menu's first row, the bids guests are sending now, each
// with its clock, its figures and Not now · Accept (greyed for a viewer),
// then How it works. A bid is a Small Bid or a Big Bid with a fixed bonus,
// sent to two or more places; the first to accept gets it. Ended bids and the
// numbers are Activity › Bids (past-bids-screen). The live list is read
// every 5 s while the screen is open and the app in front, never while an
// Accept is out; a bid that leaves it reads the page again. Every figure is
// the server's (business-bid-list).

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

export function BidsScreen({ placeId, openId: openParam }: { placeId: string; openId?: string }) {
  const { guestId } = useSession();
  const flags = useBusinessIdentity().data?.flags;
  const languageOn = flags?.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const router = useRouter();
  const role = useFramePlace(placeId).data?.role ?? null;
  // Owners and editors accept; a viewer sees Accept greyed (MESITA-6944).
  const canAccept = role === "owner" || role === "editor" || role === "superadmin";
  const now = useNow();

  // The live list, and the latest ended bids so a bid that just left has its ticket.
  const full = useQuery({ queryKey: [...bidsKeys.full(guestId, placeId), null], queryFn: ({ signal }) => readPlaceBids(placeId, null, signal) });
  const said = useErrorCopy(full.error);
  const [accepting, setAccepting] = useState<{ id: string; state: AcceptState } | null>(null);
  const [openId, setOpenId] = useState<string | null>(openParam ?? null);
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
  useEffect(() => {
    acceptingRef.current = accepting;
  }, [accepting]);
  const refetchFull = full.refetch;
  useEffect(() => {
    if (lastIds.current === liveIds) return;
    const gone = lastIds.current.split(",").filter((id) => id && !liveIds.split(",").includes(id));
    lastIds.current = liveIds;
    if (gone.length === 0) return;
    void refetchFull().then(() => {
      const a = acceptingRef.current;
      if (a && gone.includes(a.id)) {
        setAccepting(null);
        if (a.state.kind === "processing" || a.state.kind === "unknown") setOpenId(a.id);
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

  // Off, or the server says so: Customers, the first page without bids.
  if (full.data === null || (flags && flags.bids !== true)) return <Redirect href={placeHref(placeId, "customers") as Href} />;

  const history = data?.history ?? [];
  const cur = data?.currency ?? live[0]?.currency ?? history[0]?.currency ?? "mxn";
  const openBid = openId ? ([...live, ...history].find((b) => b.id === openId) ?? null) : null;
  const acceptRow = accepting ? (live.find((b) => b.id === accepting.id) ?? null) : null;
  const refresh = () => {
    void refetchFull();
    void polled.refetch();
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={full.isRefetching} onRefresh={refresh} />}>
      <PageHead title={TAB_META.bids.label} sub={lifeMin ? t("bids.intro", { count: lifeMin }) : t("bids.introNoTime")} />
      {full.isPending ? (
        <Skeleton style={styles.bone} />
      ) : !data ? (
        <ErrorState title={t("monitor.failedTitle")} message={said.message} offline={said.offline} requestId={said.requestId} onRetry={refresh} />
      ) : (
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

          <PlainCard title="Live bids" count={String(live.length)} sub={<Bold role="small" base="muted" tone="statusRedInk" text={t("bids.payBack")} />}>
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
              <Pill head label="See past bids" onPress={() => router.push(placeHref(placeId, "past-bids") as Href)} />
            </FreeRow>
          </PlainCard>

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
        </>
      )}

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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  bone: { height: 420, borderRadius: radius["2xl"] },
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
