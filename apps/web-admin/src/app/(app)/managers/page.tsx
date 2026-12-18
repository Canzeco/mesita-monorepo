import { StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { FaqCard, ConfigPageLayout, Notice, SectionCard } from "@/components/admin-ui";
import { formatCountOf } from "@/lib/format";
import { listManagers, type Manager } from "./actions";
import { ManagersClient, type Person } from "./ManagersClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// Objects › Managers (MESITA-5386). Design pass (MESITA-5692): one block per
// person, their contact lines under the name and each place they run under
// that, so a person who runs three places reads once, not three times. Below
// md the block stacks; from md the person sits left of their places. No
// table, so nothing scrolls sideways at 375 px. MESITA-7323: a search box,
// and each place's name opens the place in the Business app.

export const dynamic = "force-dynamic";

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

export default async function ManagersPage() {
  const res = await listManagers();
  const people = res.ok ? byPerson(res.managers) : [];
  // A row is one person on one place; two people on one place is one place.
  const placeCount = res.ok ? new Set(res.managers.map((m) => m.placeId)).size : 0;
  return (
    <ConfigPageLayout
        title="Managers"
        description="Everyone who runs a place on Mesita Business, with each place they run."
    >
      {!res.ok ? (
        <Notice tone="error">Couldn&apos;t load the managers: {res.error}. Reload the page to try again.</Notice>
      ) : (
        <SectionCard
          icon={<StorefrontIcon aria-hidden />}
          title="Managers"
          subtitle={`${formatCountOf(people.length, "person", "people")} · ${formatCountOf(placeCount, "place", "places")}`}
        >
          <ManagersClient people={people} />
        </SectionCard>
      )}
      <FaqCard folded items={PAGE_FAQS.managers} />
    </ConfigPageLayout>
  );
}
