import { useQuery } from "@tanstack/react-query";
import { Redirect, type Href } from "expo-router";
import { useState } from "react";

import { GuestAvatar } from "@/components/badges";
import { StatGrid } from "@/components/stat-grid";
import { useSession } from "@/features/auth";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useLocale } from "@/lib/i18n/useT";

import { placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { answerKey, BID_TIMEZONE, bidBox, bidsKeys, guestName, pctLabel, readPlaceBids, sizeKey, type BidCursor, type PlaceBid } from "../bids/api";
import { BidTicketSheet } from "../bids/bid-ticket-sheet";
import { csvText, EXPORT_MAX } from "../monitor/export";
import { ExportFile } from "../monitor/export-button";
import { count, isoLocal, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage, TableFoot, TableHead } from "../monitor/monitor-page";
import { currentPeriod, usePeriod, type MonitorPeriod } from "../monitor/period";
import { PhoneRows, type PhoneRow } from "../monitor/phone-rows";
import { ACCOUNT_CSV, accountRowLine } from "../monitor/row-account";

// PERFORMANCE › BIDS ON A PHONE (MESITA-6782, the web's PastBidsPanel): four
// numbers, then every bid sent here in the period, the live ones first, 50
// ended at a time with Older. Accept lives on the Bids page alone. A row
// opens the bid ticket. A row reads "MX$200 for MX$300 of food · Small Bid",
// the bonus, what the place owes and what it answered (Not now, or the
// guest's card declined here; MESITA-7662). Every figure is the server's
// (business-bid-list).

const money = (c: number, cur: string) => moneyLabel(c, cur.toUpperCase());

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

export function PastBidsScreen({ placeId, openId: openParam }: { placeId: string; openId?: string }) {
  const { guestId } = useSession();
  const flags = useBusinessIdentity().data?.flags;
  const languageOn = flags?.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const period = usePeriod();
  const read = useQuery({ queryKey: [...bidsKeys.full(guestId, placeId), period], queryFn: ({ signal }) => readPlaceBids(placeId, null, signal, period) });
  const [olderState, setOlder] = useState<Older | null>(null);
  const [openId, setOpenId] = useState<string | null>(openParam ?? null);

  // Off, or the server says so: Customers, the first page without bids.
  if (read.data === null || (flags && flags.bids !== true)) return <Redirect href={placeHref(placeId, "customers") as Href} />;

  const data = read.data ?? null;
  // Older rows belong to the period they were read for.
  const older = olderState?.period === period ? olderState : null;
  // The live list comes oldest first; this page is newest first throughout.
  const first = data ? [...[...data.live].reverse(), ...data.history] : [];
  const rows = [...first, ...(older?.rows ?? []).filter((o) => !first.some((f) => f.id === o.id))];
  const next = older?.rows.length ? older.next : (data?.next ?? null);
  const stats = data?.stats ?? null;
  const total = Math.max(rows.length, (stats?.ended ?? 0) + (data?.live.length ?? 0));
  const cur = data?.currency ?? rows[0]?.currency ?? "mxn";
  const openBid = openId ? (rows.find((b) => b.id === openId) ?? null) : null;

  async function loadOlder() {
    if (!next) return;
    const had = older?.rows ?? [];
    setOlder({ period, rows: had, next, loading: true, failed: false });
    const r = await readPlaceBids(placeId, next, undefined, period).catch(() => null);
    setOlder(r ? { period, rows: [...had, ...r.history], next: r.next, loading: false, failed: false } : { period, rows: had, next, loading: false, failed: true });
  }

  return (
    <MonitorPage
      tab="past-bids"
      t={t}
      pending={read.isPending}
      error={read.error}
      refreshing={read.isRefetching}
      onRefresh={() => {
        setOlder(null);
        void read.refetch();
      }}
      action={<ExportFile name="bids" build={() => bidsCsv(placeId, t)} />}
    >
      {stats ? (
        <StatGrid
          stats={[
            { label: "Live now", value: count(stats.live), note: t("bids.note.liveNow") },
            { label: "Accepted", value: count(stats.accepted), note: t("bids.note.accepted", { count: stats.sent }) },
            { label: "You received", value: money(stats.received_cents, cur), note: t("bids.note.youReceived"), ink: "green" },
            { label: "You owe", value: money(stats.credit_cents, cur), note: t("bids.note.owe"), ink: "red" },
          ]}
        />
      ) : null}
      <MonitorCard>
        <TableHead title="Bids" total={total} />
        {rows.length === 0 ? <MonitorEmpty text={t("bids.historyEmpty")} /> : <PhoneRows rows={rows} describe={(b) => describe(b, t, lng, data?.accounts)} onOpen={(b) => setOpenId(b.id)} />}
        <TableFoot t={t} shown={rows.length} total={total} more={next !== null} busy={older?.loading ?? false} error={older?.failed ? t("bids.stale") : null} onOlder={() => void loadOlder()} />
      </MonitorCard>
      {openBid ? <BidTicketSheet bid={openBid} secondsLeft={null} t={t} lng={lng} onClose={() => setOpenId(null)} /> : null}
    </MonitorPage>
  );
}
