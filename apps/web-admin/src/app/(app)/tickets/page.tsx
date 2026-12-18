import { FaqCard, ConfigPageLayout, PageTabs } from "@/components/admin-ui";
import { listTickets } from "./actions";
import { listReservations } from "./reservations-actions";
import { ReservationsTable } from "./ReservationsTable";
import { TICKET_TABS, type TicketList } from "./tickets-model";
import { TicketsTable } from "./TicketsTable";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

// TICKETS (Pato, 2026-12-18, MESITA-7412: "a centralized console of all the
// business activity but of all the places"): Business › Activity's lists, for
// every place at once, plus the reservations Mesita made. Each pill is a link
// and reads only its own list. What needs a person is on Revisions › Issues,
// the weekly numbers on Analysis › Sales.
const TABS = TICKET_TABS.map((t, i) => ({ href: i === 0 ? "/tickets" : `/tickets?tab=${t.key}`, label: t.label }));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ tab?: string; guest?: string | string[] }> }) {
  const { tab, guest } = await searchParams;
  const at = Math.max(0, TICKET_TABS.findIndex((t) => t.key === tab));
  const { key, label } = TICKET_TABS[at];
  return (
    <ConfigPageLayout
      title="Tickets"
      description="What happened at every place, newest first."
      subnav={<PageTabs label="Tickets" tabs={TABS} current={TABS[at].href} />}
    >
      {key === "reservations" ? <ReservationsTab guest={guest} /> : <ListTab list={key} title={label} />}
      <FaqCard folded items={PAGE_FAQS.tickets} />
    </ConfigPageLayout>
  );
}

async function ListTab({ list, title }: { list: TicketList; title: string }) {
  const r = await listTickets(list);
  return <TicketsTable key={list} list={list} title={title} initial={r.ok ? r : null} loadError={r.ok ? null : r.error} />;
}

/** `?guest=<id>` keeps one guest's tickets: the link Consumers prints (MESITA-7325). */
async function ReservationsTab({ guest: raw }: { guest?: string | string[] }) {
  const one = Array.isArray(raw) ? raw[0] : raw;
  const guest = one && UUID.test(one) ? one : null;
  const res = await listReservations(guest);
  return (
    <ReservationsTable
      key={guest ?? "all"}
      guest={guest}
      reservations={res.ok ? res.reservations : []}
      capped={res.ok ? res.capped : false}
      loadError={res.ok ? null : res.error}
    />
  );
}
