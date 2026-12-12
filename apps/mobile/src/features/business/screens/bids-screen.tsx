import { useQuery } from "@tanstack/react-query";
import { usePeriod } from "../monitor/period";
import { Redirect, useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar } from "@/components/badges";
import { Icon } from "@/components/icon";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { pctLabel } from "@/features/pay";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useLocale } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { placeHref } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT } from "../access/words";
import { AcceptSheet, type AcceptState } from "../bids/accept-sheet";
import {
  acceptPlaceBid,
  BID_TIMEZONE,
  bidBox,
  bidsKeys,
  BIDS_PAGE_POLL_MS,
  guestName,
  readPlaceBids,
  secondsLeftNow,
  useLiveBids,
  type BidCursor,
  type PlaceBid,
} from "../bids/api";
import { BidTicketSheet } from "../bids/bid-ticket-sheet";
import { LiveBidBlock } from "../bids/live-bid-block";
import { count, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage, TableHead } from "../monitor/monitor-page";
import { PhoneRows, type PhoneRow } from "../monitor/phone-rows";

// MONITOR › BIDS ON A PHONE (MESITA-6544, the web's places/[id]/bids): the
// four numbers (Live now · Accepted · You received in green · Credit you
// gave), Live now as blocks with their clocks and Accept (left out for an
// editor), then History, 50 at a time. The live list is read every 5 s while
// the screen is open and the app in front, never while an Accept is out; a
// bid that leaves it reads the page again. A row opens the bid ticket. Every
// figure is the server's (business-bid-list).

const money = (c: number, cur: string) => moneyLabel(c, cur.toUpperCase());

function historyRow(b: PlaceBid, lng: string): PhoneRow {
  const box = bidBox(b.status);
  return {
    key: b.id,
    face: <GuestAvatar photo={b.guest.private ? null : b.guest.avatar_url} size={28} />,
    name: guestName(b.guest),
    quiet: b.guest.private,
    sub: when(b.created_at, BID_TIMEZONE, lng),
    main: money(b.amount_cents, b.currency),
    status: box ? { label: box.label, tone: box.tone } : null,
    lines: [
      { label: "Bonus", value: `${money(b.bonus_cents, b.currency)} · ${pctLabel(b.bonus_bps)}`, numeric: true },
      { label: "Credit you owe", value: money(b.credit_cents, b.currency), numeric: true, ink: "red" },
    ],
  };
}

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
  const canAccept = role === "owner" || role === "superadmin";
  const now = useNow();

  // MESITA-6754: History and the four numbers follow the period.
  const period = usePeriod();
  const full = useQuery({ queryKey: [...bidsKeys.full(guestId, placeId), period], queryFn: ({ signal }) => readPlaceBids(placeId, null, signal, period) });
  const [older, setOlder] = useState<{ rows: PlaceBid[]; next: BidCursor; loading: boolean }>({ rows: [], next: null, loading: false });
  const [accepting, setAccepting] = useState<{ id: string; state: AcceptState } | null>(null);
  const [openId, setOpenId] = useState<string | null>(openParam ?? null);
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
  const readAt = fromPoll?.readAt ?? data?.readAt ?? now;
  const left = (b: PlaceBid) => secondsLeftNow(b, readAt, now);

  // A bid that leaves the live list moves to History: read the page again.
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

  async function loadOlder() {
    const next = older.next ?? data?.next ?? null;
    if (!next) return;
    setOlder((o) => ({ ...o, loading: true }));
    try {
      const r = await readPlaceBids(placeId, next, undefined, period);
      setOlder((o) => ({
        rows: r ? [...o.rows, ...r.history.filter((h) => !o.rows.some((x) => x.id === h.id))] : o.rows,
        next: r?.next ?? null,
        loading: false,
      }));
    } catch {
      setOlder((o) => ({ ...o, loading: false }));
    }
  }

  if (full.data === null || (flags && flags.bids !== true)) return <Redirect href={`/business/place/${encodeURIComponent(placeId)}` as Href} />;

  const firstPage = data?.history ?? [];
  const history = [...firstPage, ...older.rows.filter((x) => !firstPage.some((h) => h.id === x.id))];
  const next = older.rows.length ? older.next : (data?.next ?? null);
  const stats = data?.stats ?? null;
  const historyTotal = Math.max(history.length, stats?.ended ?? 0);
  const cur = live[0]?.currency ?? history[0]?.currency ?? "mxn";
  const all = [...live, ...history];
  const openBid = openId ? (all.find((b) => b.id === openId) ?? null) : null;
  const acceptRow = accepting ? (live.find((b) => b.id === accepting.id) ?? null) : null;
  const stale = polled.isError;

  return (
    <MonitorPage
      tab="bids"
      t={t}
      pending={full.isPending}
      error={full.error}
      refreshing={full.isRefetching}
      onRefresh={() => {
        setOlder({ rows: [], next: null, loading: false });
        void full.refetch();
        void polled.refetch();
      }}
      action={
        <Pressable accessibilityRole="link" onPress={() => router.push(placeHref(placeId, "payments") as Href)} hitSlop={8} style={styles.settings}>
          <Icon name="settings" size={14} />
          <Text role="label">Settings in Payments</Text>
        </Pressable>
      }
    >
      {stats ? (
        <StatGrid
          stats={[
            { label: "Live now", value: count(stats.live) },
            { label: "Accepted", value: count(stats.accepted), note: t("bids.acceptedOf", { count: stats.sent }) },
            { label: "You received", value: money(stats.received_cents, cur), note: t("bids.oweMesita", { amount: money(stats.fee_cents, cur) }), ink: "green" },
            { label: "Credit you gave", value: money(stats.credit_cents, cur), note: t("bids.ofItBonus", { amount: money(stats.bonus_cents, cur) }) },
          ]}
        />
      ) : null}

      {stale ? (
        <Text role="small" tone="muted" accessibilityLiveRegion="polite">
          {t("bids.stale")}
        </Text>
      ) : null}

      <MonitorCard>
        <View style={styles.cardHead}>
          <Text role="strong" accessibilityRole="header">
            Live now
          </Text>
          {credit ? (
            <Text role="caption" tone="muted">
              {t("bids.creditAvailable", { available: money(credit.available_cents, cur), limit: money(credit.limit_cents, cur) })}
            </Text>
          ) : null}
        </View>
        {live.length === 0 ? (
          <MonitorEmpty text={t("bids.liveEmpty")} />
        ) : (
          live.map((b) => (
            <LiveBidBlock
              key={b.id}
              bid={b}
              secondsLeft={left(b)}
              canAccept={canAccept}
              busy={accepting !== null}
              t={t}
              onAccept={() => setAccepting({ id: b.id, state: { kind: "idle" } })}
              onOpen={() => setOpenId(b.id)}
            />
          ))
        )}
      </MonitorCard>

      <MonitorCard>
        {/* The web's History head says no count: its foot says "Showing N of M". */}
        <TableHead title="History" total={null} />
        {history.length === 0 ? (
          <MonitorEmpty text={t("bids.historyEmpty")} />
        ) : (
          <>
            <PhoneRows rows={history} describe={(b) => historyRow(b, lng)} onOpen={(b) => setOpenId(b.id)} />
            <View style={styles.foot}>
              <Text role="small" tone="muted">
                {t("bids.showing", { shown: history.length, total: historyTotal })}
              </Text>
              {next ? (
                <Pressable accessibilityRole="button" disabled={older.loading} onPress={() => void loadOlder()} style={styles.older}>
                  <Text role="label">{older.loading ? "Loading…" : "Older"}</Text>
                </Pressable>
              ) : null}
            </View>
          </>
        )}
      </MonitorCard>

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
      {openBid ? <BidTicketSheet bid={openBid} secondsLeft={openBid.status === "live" ? left(openBid) : null} t={t} lng={lng} onClose={() => setOpenId(null)} /> : null}
    </MonitorPage>
  );
}

const styles = StyleSheet.create({
  cardHead: { gap: 2, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  older: { minHeight: 40, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
  settings: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
});
