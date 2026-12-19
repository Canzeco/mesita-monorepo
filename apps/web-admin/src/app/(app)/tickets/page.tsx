import { ConfigPageLayout, Notice, PageTabs } from "@/components/admin-ui";
import { getVoucherTicket } from "../payments/actions";
import { listTickets } from "./actions";
import { listReservations } from "./reservations-actions";
import { ReservationsTable } from "./ReservationsTable";
import { TICKET_TABS, type TicketList } from "./tickets-model";
import { TicketsTable } from "./TicketsTable";
import { VoucherTicketPanel } from "./VoucherTicketPanel";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

// TICKETS (Pato, 2026-12-18, MESITA-7412: "a centralized console of all the
// business activity but of all the places"): Business › Activity's lists, for
// every place at once, plus the reservations Mesita made. Each pill is a link
// and reads only its own list. What needs a person is on /issues,
// the weekly numbers on Analysis › Trends. `?tab=vouchers&ticket=<id>` opens one
// voucher's ticket above its list (MESITA-5603).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABS = TICKET_TABS.map((t, i) => ({ href: i === 0 ? "/tickets" : `/tickets?tab=${t.key}`, label: t.label }));

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ tab?: string; ticket?: string }> }) {
  const { tab, ticket } = await searchParams;
  const at = Math.max(0, TICKET_TABS.findIndex((t) => t.key === tab));
  const { key, label } = TICKET_TABS[at];
  return (
    <ConfigPageLayout
      faqs={PAGE_FAQS.tickets}
      title="Tickets"
      description="What happened at every place, newest first."
      subnav={<PageTabs label="Tickets" tabs={TABS} current={TABS[at].href} />}
    >
      {key === "vouchers" && typeof ticket === "string" && UUID.test(ticket) ? <VoucherTicketCard id={ticket} /> : null}
      {key === "reservations" ? <ReservationsTab /> : <ListTab list={key} title={label} />}
    </ConfigPageLayout>
  );
}

async function VoucherTicketCard({ id }: { id: string }) {
  const r = await getVoucherTicket(id);
  return r.ok ? <VoucherTicketPanel ticket={r.ticket} /> : <Notice tone="error">{`Couldn't open the voucher ticket: ${r.error}`}</Notice>;
}

async function ListTab({ list, title }: { list: TicketList; title: string }) {
  const r = await listTickets(list);
  return <TicketsTable key={list} list={list} title={title} initial={r.ok ? r : null} loadError={r.ok ? null : r.error} />;
}

async function ReservationsTab() {
  const res = await listReservations();
  return (
    <ReservationsTable
      reservations={res.ok ? res.reservations : []}
      capped={res.ok ? res.capped : false}
      loadError={res.ok ? null : res.error}
    />
  );
}
