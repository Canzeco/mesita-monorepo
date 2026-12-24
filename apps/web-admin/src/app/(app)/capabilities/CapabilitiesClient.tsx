"use client";

// Capabilities (MESITA-7700): five switches in one box, and under it the
// Rewards test places (MESITA-7740), all under the page's one Save. A switch
// that goes off hides a whole product for every guest and every place at the
// next request, so each one is named in the confirm, and so is each place that
// joins or leaves the list. Card's page only says it is not available yet
// (MESITA-7758), so its row says so.

import { ToggleRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Notice, SectionCard, SwitchRow, usePageSave } from "@/components/admin-ui";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { getCapabilities, updateCapabilities } from "./actions";
import { type Capabilities, CAPABILITY_ROWS, TEST_PLACES_MAX } from "./catalog";
import { type PlaceChoices, TestPlaces } from "./TestPlaces";

export function CapabilitiesClient({
  initialConfig,
  initialUpdatedAt,
  loadError,
  places,
}: {
  initialConfig: Capabilities;
  initialUpdatedAt: string | null;
  loadError: string | null;
  /** Every place on Mesita, still loading: the switches never wait for it. */
  places: Promise<PlaceChoices>;
}) {
  const { cfg, setCfg, saved, pending, error, loadBlocked, readStamp, saveWith } = useConfigEditor({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: getCapabilities,
  });
  // The first read of the places is the one kept: a save reads the page again,
  // and the places did not change with it.
  const [placesOnce] = useState(places);
  // The names of the places touched here, for the confirm.
  const [names, setNames] = useState<Record<string, string>>({});
  const called = (id: string) => names[id] ?? "a place";

  const moved = CAPABILITY_ROWS.filter((r) => cfg[r.key] !== saved[r.key]);
  const added = cfg.rewards_test_places.filter((id) => !saved.rewards_test_places.includes(id));
  const removed = saved.rewards_test_places.filter((id) => !cfg.rewards_test_places.includes(id));
  const dirty = moved.length + added.length + removed.length > 0;
  const saving = usePageSave("Capabilities", {
    dirty,
    blocked: loadBlocked,
    confirm: dirty ? (
      <ul className="flex flex-col gap-ds-xs text-ds-subhead">
        {moved.map((r) => (
          <li key={r.key}>
            {cfg[r.key]
              ? `${r.label} comes back everywhere, for every guest and every place.`
              : `${r.label} is hidden everywhere, for every guest and every place.`}
          </li>
        ))}
        {added.map((id) => (
          <li key={id}>{`Rewards works at ${called(id)} while its switch is off.`}</li>
        ))}
        {removed.map((id) => (
          <li key={id}>{`Rewards stops at ${called(id)} while its switch is off. A full card there is still owed.`}</li>
        ))}
      </ul>
    ) : null,
    save: () => saveWith((c) => updateCapabilities(c, readStamp(), saved)),
    discard: () => setCfg(saved),
  });
  const off = saving || pending || loadBlocked;

  return (
    <>
      {loadBlocked ? (
        <Notice tone="error">{`The live switches did not load, so the ones below are defaults and cannot be saved. ${error ?? ""}`}</Notice>
      ) : null}
      <SectionCard icon={<ToggleRightIcon aria-hidden />} title="Products">
        <div className="flex flex-col gap-ds-md">
          {CAPABILITY_ROWS.map((r) => (
            <SwitchRow
              key={r.key}
              label={r.label}
              hint={r.key === "card" ? "Its page says it is not available yet" : undefined}
              checked={cfg[r.key]}
              pending={off}
              onCheckedChange={(on) => setCfg((c) => ({ ...c, [r.key]: on }))}
            />
          ))}
        </div>
      </SectionCard>
      {/* A list that did not load is not an empty list: it is not drawn. */}
      {loadBlocked ? null : (
        <TestPlaces
          ids={cfg.rewards_test_places}
          places={placesOnce}
          off={off}
          onAdd={(place) => {
            setNames((n) => ({ ...n, [place.id]: place.name }));
            setCfg((c) =>
              c.rewards_test_places.includes(place.id) || c.rewards_test_places.length >= TEST_PLACES_MAX
                ? c
                : { ...c, rewards_test_places: [...c.rewards_test_places, place.id] },
            );
          }}
          onRemove={(id, name) => {
            if (name) setNames((n) => ({ ...n, [id]: name }));
            setCfg((c) => ({ ...c, rewards_test_places: c.rewards_test_places.filter((x) => x !== id) }));
          }}
        />
      )}
    </>
  );
}
