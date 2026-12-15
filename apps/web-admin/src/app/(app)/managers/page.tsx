import { StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { Chip, EmptyState, Notice, PageContainer, PageHeader, SectionCard } from "@/components/admin-ui";
import { formatCountOf, formatShortDate, humanizeCode } from "@/lib/format";
import { listManagers, type Manager } from "./actions";

// People › Managers (MESITA-5386). Design pass (MESITA-5692): one block per
// person, their contact lines under the name and each place they run under
// that, so a person who runs three places reads once, not three times. Below
// md the block stacks; from md the person sits left of their places. No
// table, so nothing scrolls sideways at 375 px.

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { phone_code: "Phone call code" };

type Person = {
  consumerId: string;
  name: string;
  code: string | null;
  email: string | null;
  phone: string | null;
  places: Manager[];
};

/** The rows grouped by person, in the order the list first names them. */
function byPerson(rows: Manager[]): Person[] {
  const people = new Map<string, Person>();
  for (const m of rows) {
    const p = people.get(m.consumerId);
    if (p) {
      p.places.push(m);
      continue;
    }
    people.set(m.consumerId, {
      consumerId: m.consumerId,
      name: m.name,
      code: m.code,
      email: m.email,
      phone: m.phone,
      places: [m],
    });
  }
  return [...people.values()];
}

/** A live seat's `expires_at` is 'infinity' (NaN here), so it reads Active;
 *  Expired is left for an old row whose finite end date has passed. */
function status(m: Manager) {
  if (m.expiresAt && new Date(m.expiresAt).getTime() <= Date.now()) return <Chip tone="neutral">Expired</Chip>;
  return <Chip tone="success">Active</Chip>;
}

/** Name and member number, then Email and Phone; long strings break, never widen the row. */
function PersonCell({ p }: { p: Person }) {
  const lines = [
    p.email ? { label: "Email", value: p.email } : null,
    p.phone ? { label: "Phone", value: p.phone } : null,
  ].filter((l): l is { label: string; value: string } => l !== null);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="min-w-0">
        <p className="text-foreground font-semibold break-words">{p.name}</p>
        {p.code ? <p className="type-label text-muted-foreground mt-0.5">#{p.code}</p> : null}
      </div>
      {lines.length > 0 ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
          {lines.map((l) => (
            <div key={l.label} className="contents">
              <dt className="text-muted-foreground">{l.label}</dt>
              <dd className="text-foreground min-w-0 [overflow-wrap:anywhere]">{l.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-muted-foreground text-sm">No email or phone.</p>
      )}
    </div>
  );
}

/** Each place the person runs: the place and its status, then role, how it was proved and since when. */
function PlaceLines({ places }: { places: Manager[] }) {
  return (
    <ul className="divide-border border-border bg-muted/30 divide-y rounded-xl border">
      {places.map((m) => (
        <li key={m.id} className="flex flex-col gap-1 px-3 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="text-foreground min-w-0 font-medium break-words">{m.place}</span>
            {status(m)}
          </div>
          <p className="type-label text-muted-foreground">
            {[
              m.role ? humanizeCode(m.role) : null,
              m.method ? `Proved by ${METHOD[m.method] ?? humanizeCode(m.method)}` : null,
              `Since ${formatShortDate(m.verifiedAt ?? m.createdAt)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </li>
      ))}
    </ul>
  );
}

export default async function ManagersPage() {
  const res = await listManagers();
  const people = res.ok ? byPerson(res.managers) : [];
  // A row is one person on one place; two people on one place is one place.
  const placeCount = res.ok ? new Set(res.managers.map((m) => m.placeId)).size : 0;
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Managers"
        description="Everyone who runs a place on Mesita Business, with each place they run."
      />
      {!res.ok ? (
        <Notice tone="error">Couldn&apos;t load the managers: {res.error}. Reload the page to try again.</Notice>
      ) : (
        <SectionCard
          icon={<StorefrontIcon aria-hidden />}
          title="Managers"
          subtitle={`${formatCountOf(people.length, "person", "people")} · ${formatCountOf(placeCount, "place", "places")}`}
        >
          <div className="mt-4">
            {people.length === 0 ? (
              <EmptyState>No one manages a place yet.</EmptyState>
            ) : (
              <ul className="divide-border border-border divide-y border-t" data-admin-managers>
                {people.map((p) => (
                  <li
                    key={p.consumerId}
                    className="grid grid-cols-1 gap-3 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-6"
                  >
                    <PersonCell p={p} />
                    <PlaceLines places={p.places} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SectionCard>
      )}
    </PageContainer>
  );
}
