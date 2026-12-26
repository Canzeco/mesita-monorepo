import { useQuery } from "@tanstack/react-query";
import { Redirect, type Href } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { GuestAvatar } from "@/components/badges";
import { StatGrid } from "@/components/stat-grid";
import { useSession } from "@/features/auth";
import { space } from "@/theme";

import { placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessLng, useBusinessT, type BusinessT } from "../access/words";
import { answerKey, BID_TIMEZONE, bidBox, bidsKeys, guestName, pctLabel, readPlaceBids, sizeKey, type BidCursor, type PlaceBid } from "../bids/api";
import { HowBidsWork, LiveBids } from "../bids/live-bids";
import { csvText, EXPORT_MAX } from "../monitor/export";
import { ExportFile } from "../monitor/export-button";
import { count, isoLocal, money, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, TableFoot, TableHead } from "../monitor/monitor-page";
import { currentPeriod, usePeriod, type MonitorPeriod } from "../monitor/period";
import { PhoneRows, type PhoneRow } from "../monitor/phone-rows";
import { ACCOUNT_CSV, accountRowLine } from "../monitor/row-account";

// THE BIDS ON A PHONE, inside Activity › Vouchers since MESITA-8036 (MESITA-6782, the web's PastBidsPanel; the live
// bids joined it in MESITA-7738): the live bids with Not now and Accept
// (bids/live-bids), four numbers, every ended bid of the period, 50 at a time
// with Older, then How it works. The live bids stay out of the list: they are
// the card on top. The export has both. A row opens the bid ticket. A row reads "MX$200 for MX$300 of food · Small Bid",
// the bonus, what the place owes and what it answered (Not now, or the
// guest's card declined here; MESITA-7662). Every figure is the server's
// (business-bid-list).

function describe(b: PlaceBid, t: BusinessT, lng: string, accounts: number | undefined): PhoneRow {
  const box = bidBox(b.status);
  const answer = answerKey(b.your_answer);
  return {
    key: b.id,
    face: <GuestAvatar photo={b.guest.private ? null : b.guest.avatar_url} size={28} />,
    name: guestName(b.guest),
    quiet: b.guest.private,
    sub: when(b.created_at, BID_TIMEZONE, lng),
    main: money(b.amount_cents, b.currency),
    status: box ? { label: box.label, tone: box.tone } : null,
    lines: [
      { label: "Bid", value: t("bids.deal", { paid: money(b.amount_cents, b.currency), credit: money(b.credit_cents, b.currency), size: t(sizeKey(b.size)) }) },
      { label: "Bonus", value: `${money(b.bonus_cents, b.currency)} · +${pctLabel(b.bonus_bps)}`, numeric: true },
      { label: "You owe", value: money(b.credit_cents, b.currency), numeric: true, ink: "red" },
      ...(answer ? [{ label: "Your answer", value: t(answer) }] : []),
      ...accountRowLine(b, accounts),
    ],
  };
}

const answerWord = (b: PlaceBid, t: BusinessT): string => {
  const key = answerKey(b.your_answer);
  return key ? t(key) : "";
};
const EXPORT_HEAD = ["Guest", "When", "Size", "Guest paid", "Bonus", "Bonus %", "You owe", "You receive", "Places sent to", "Your answer", "Status", "Bid ID", ...ACCOUNT_CSV.map((c) => c.label)];
const exportRow = (b: PlaceBid, t: BusinessT): string[] => [
  guestName(b.guest),
  isoLocal(b.created_at, BID_TIMEZONE),
  b.size ? t(sizeKey(b.size)) : "",
  money(b.amount_cents, b.currency),
  money(b.bonus_cents, b.currency),
  pctLabel(b.bonus_bps),
  money(b.credit_cents, b.currency),
  money(b.place_cents, b.currency),
  String(b.places_count),
  answerWord(b, t),
  bidBox(b.status)?.label ?? "",
  b.id,
  ...ACCOUNT_CSV.map((c) => c.cell(b)),
];

/** Both lists in one file, every page of the period. */
async function bidsCsv(placeId: string, t: BusinessT): Promise<string> {
  const period = currentPeriod();
  const out: string[][] = [EXPORT_HEAD];
  let before: BidCursor = null;
  do {
    const page = await readPlaceBids(placeId, before, undefined, period);
    if (!page) break;
    if (!before) out.push(...[...page.live].reverse().map((b) => exportRow(b, t)));
    out.push(...page.history.map((b) => exportRow(b, t)));
    before = page.next;
  } while (before && out.length <= EXPORT_MAX);
  return csvText(out);
}

type Older = { period: MonitorPeriod; rows: PlaceBid[]; next: BidCursor; loading: boolean; failed: boolean };

/** The place's bids, for Activity › Vouchers (MESITA-8036): nothing while
 *  the flag is off or the server says so. Its own read: the live bids never
 *  wait on the vouchers. */
export function BidsPanel({ placeId, openId: openParam }: { placeId: string; openId?: string }) {
  const { guestId } = useSession();
  const flags = useBusinessIdentity().data?.flags;
  const languageOn = flags?.business_language === true;
  const t = useBusinessT(languageOn);
  const lng = useBusinessLng(languageOn);
  const period = usePeriod();
  const read = useQuery({ queryKey: [...bidsKeys.full(guestId, placeId), period], queryFn: ({ signal }) => readPlaceBids(placeId, null, signal, period) });
  const [olderState, setOlder] = useState<Older | null>(null);
  const [openId, setOpenId] = useState<string | null>(openParam ?? null);

  // Off, or the server says so: the vouchers alone.
  if (read.data === null || !flags || flags.bids !== true) return null;

  const data = read.data ?? null;
  // Older rows belong to the period they were read for.
  const older = olderState?.period === period ? olderState : null;
  const first = data?.history ?? [];
  const rows = [...first, ...(older?.rows ?? []).filter((o) => !first.some((f) => f.id === o.id))];
  const next = older?.rows.length ? older.next : (data?.next ?? null);
  const stats = data?.stats ?? null;
  const total = Math.max(rows.length, stats?.ended ?? 0);
  const cur = data?.currency ?? data?.live[0]?.currency ?? rows[0]?.currency ?? "mxn";

  async function loadOlder() {
    if (!next) return;
    const had = older?.rows ?? [];
    setOlder({ period, rows: had, next, loading: true, failed: false });
    const r = await readPlaceBids(placeId, next, undefined, period).catch(() => null);
    setOlder(r ? { period, rows: [...had, ...r.history], next: r.next, loading: false, failed: false } : { period, rows: had, next, loading: false, failed: true });
  }

  return (
    <View style={styles.gap}>
      {/* The live bids never wait on the period's read, nor go with it: an Accept may be out. */}
      <LiveBids
        placeId={placeId}
        t={t}
        lng={lng}
        rows={rows}
        openId={openId}
        setOpenId={setOpenId}
        onEnded={() => {
          // Older reads again from the new first page: its last bid moved.
          setOlder(null);
          void read.refetch();
        }}
      />
      {stats ? (
        <StatGrid
          stats={[
            { label: "Sent to you", value: count(stats.sent), note: t("bids.note.sentToYou") },
            { label: "Accepted", value: count(stats.accepted), note: t("bids.note.accepted", { count: stats.sent }) },
            { label: "You received", value: money(stats.received_cents, cur), note: t("bids.note.youReceived"), ink: "green" },
            { label: "You owe", value: money(stats.credit_cents, cur), note: t("bids.note.owe"), ink: "red" },
          ]}
        />
      ) : null}
      {data ? (
        <>
          <View style={styles.export}>
            <ExportFile name="bids" build={() => bidsCsv(placeId, t)} />
          </View>
          <MonitorCard>
            <TableHead title="Past bids" total={total} />
            {rows.length === 0 ? <MonitorEmpty text={t("bids.historyEmpty")} /> : <PhoneRows rows={rows} describe={(b) => describe(b, t, lng, data.accounts)} onOpen={(b) => setOpenId(b.id)} />}
            <TableFoot t={t} shown={rows.length} total={total} more={next !== null} busy={older?.loading ?? false} error={older?.failed ? t("bids.stale") : null} onOlder={() => void loadOlder()} />
          </MonitorCard>
          <HowBidsWork t={t} />
        </>
      ) : null}
    </View>
  );
}

/** ACTIVITY › BIDS, the old address: the bids are on Vouchers (MESITA-8036), with the ticket it asked to open. */
export function PastBidsScreen({ placeId, openId }: { placeId: string; openId?: string }) {
  return <Redirect href={`${placeHref(placeId, "vouchers")}${openId ? `?open=${encodeURIComponent(openId)}` : ""}` as Href} />;
}

const styles = StyleSheet.create({ gap: { gap: space.lg }, export: { alignItems: "flex-end" } });
