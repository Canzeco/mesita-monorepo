import { PageContainer, PageHeader } from "@/components/admin-ui";
import { listReservations } from "./actions";
import { ReservationsTable } from "./ReservationsTable";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// `?guest=<id>` keeps one guest's tickets: the link Consumers prints (MESITA-7325).
export default async function ManageReservationsPage({ searchParams }: { searchParams: Promise<{ guest?: string | string[] }> }) {
  const raw = (await searchParams).guest;
  const one = Array.isArray(raw) ? raw[0] : raw;
  const guest = one && UUID.test(one) ? one : null;
  const res = await listReservations(guest);
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Reservations" description="Every reservation ticket, newest first." />
      <ReservationsTable
        key={guest ?? "all"}
        guest={guest}
        reservations={res.ok ? res.reservations : []}
        capped={res.ok ? res.capped : false}
        loadError={res.ok ? null : res.error}
      />
    </PageContainer>
  );
}
