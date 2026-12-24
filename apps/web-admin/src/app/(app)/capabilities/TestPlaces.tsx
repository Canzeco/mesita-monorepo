"use client";

// The Rewards test places (MESITA-7740): the places where Rewards works while
// its switch is off. A search by name over Mesita's own places, Add, Remove,
// 20 at most. Nothing here saves: the list rides the page's one Save.

import { FlaskIcon } from "@phosphor-icons/react";
import { Suspense, use, useMemo, useState } from "react";
import { Button, EmptyState, Notice, SearchField, SectionCard, Spinner } from "@/components/admin-ui";
import type { ActionResult } from "@/lib/action-result";
import { type PlaceChoice, TEST_PLACES_MAX } from "./catalog";

export type PlaceChoices = ActionResult<{ places: PlaceChoice[] }>;

/** How many matches the search shows before it asks for more letters. */
const SHOWN = 8;

/** Lower case, no accents: "cafe" finds "Café". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const ROW = "border-ds-separator bg-ds-paper flex min-h-11 items-center justify-between gap-ds-lg rounded-ds-lg border px-ds-lg py-ds-md";

function PlaceRow({ name, detail, action }: { name: string; detail: string | null; action: React.ReactNode }) {
  return (
    <li className={ROW}>
      <div className="flex min-w-0 flex-col gap-ds-xs">
        <span className="text-ds-body break-words">{name}</span>
        {detail ? <span className="text-ds-muted text-ds-footnote break-words">{detail}</span> : null}
      </div>
      {action}
    </li>
  );
}

function TestPlacesBody({
  ids,
  places,
  off,
  onAdd,
  onRemove,
}: {
  ids: readonly string[];
  places: Promise<PlaceChoices>;
  off: boolean;
  onAdd: (place: PlaceChoice) => void;
  onRemove: (id: string, name: string | null) => void;
}) {
  const loaded = use(places);
  const [query, setQuery] = useState("");
  const all = useMemo(() => (loaded.ok ? loaded.places.map((p) => ({ place: p, key: fold(p.name) })) : []), [loaded]);
  const byId = useMemo(() => new Map(all.map(({ place }) => [place.id, place])), [all]);

  const full = ids.length >= TEST_PLACES_MAX;
  const words = fold(query).split(/\s+/).filter(Boolean);
  const searching = !full && words.join("").length >= 2;
  const hits = searching ? all.filter(({ place, key }) => !ids.includes(place.id) && words.every((w) => key.includes(w))) : [];

  return (
    <div className="flex flex-col gap-ds-lg">
      {loaded.ok ? (
        <div className="flex flex-col gap-ds-md">
          <SearchField
            aria-label="Search a place by name"
            placeholder="Search a place by name"
            value={query}
            onChange={setQuery}
            disabled={off || full}
          />
          {full ? (
            <p className="text-ds-muted text-ds-footnote">{`${TEST_PLACES_MAX} places at most. Remove one to add another.`}</p>
          ) : null}
          {searching && hits.length === 0 ? (
            <p className="text-ds-muted text-ds-footnote">No other place has that name.</p>
          ) : null}
          {hits.length > 0 ? (
            <ul className="flex flex-col gap-ds-sm" aria-label="Places found">
              {hits.slice(0, SHOWN).map(({ place }) => (
                <PlaceRow
                  key={place.id}
                  name={place.name}
                  detail={place.address}
                  action={
                    <Button size="sm" tone="secondary" disabled={off} aria-label={`Add ${place.name}`} onClick={() => onAdd(place)}>
                      Add
                    </Button>
                  }
                />
              ))}
            </ul>
          ) : null}
          {hits.length > SHOWN ? (
            <p className="text-ds-muted text-ds-footnote">{`${hits.length - SHOWN} more. Type more of the name.`}</p>
          ) : null}
        </div>
      ) : (
        <Notice tone="warning">{`The places did not load, so none can be added and the ones below show their ids. Reload to try again. ${loaded.error}`}</Notice>
      )}
      {ids.length === 0 ? (
        <EmptyState>No test places. While the switch is off, Rewards works nowhere.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-ds-sm" aria-label="Test places">
          {ids.map((id) => {
            const place = byId.get(id);
            const name = place?.name ?? (loaded.ok ? "A place that is no longer on Mesita" : id);
            return (
              <PlaceRow
                key={id}
                name={name}
                detail={place ? place.address : loaded.ok ? id : null}
                action={
                  <Button
                    size="sm"
                    tone="danger-ghost"
                    disabled={off}
                    aria-label={`Remove ${name}`}
                    onClick={() => onRemove(id, place?.name ?? null)}
                  >
                    Remove
                  </Button>
                }
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function TestPlaces(props: Parameters<typeof TestPlacesBody>[0]) {
  return (
    <SectionCard
      icon={<FlaskIcon aria-hidden />}
      title="Rewards test places"
      subtitle="Rewards works at these places while the switch is off."
      right={<span className="text-ds-muted text-ds-footnote">{`${props.ids.length} of ${TEST_PLACES_MAX}`}</span>}
    >
      <Suspense fallback={<Spinner label="Loading places" />}>
        <TestPlacesBody {...props} />
      </Suspense>
    </SectionCard>
  );
}
