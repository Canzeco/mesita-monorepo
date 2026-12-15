"use client";

import { Search } from "lucide-react";
import { NumberField, SectionCard, SwitchRow } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  NAME_ADMIN_TEXT_MAX,
  NAME_IDLE_SEC_MAX,
  NAME_IDLE_SEC_MIN,
  NAME_LANE_COUNT_MAX,
  NAME_POPULARITY_FLOOR_MAX,
  NAME_POPULARITY_FLOOR_MIN,
  POPULARITY_ROOT_MAX,
  POPULARITY_ROOT_MIN,
  type DiscoveryConfig,
} from "./catalog";
import { HowItWorks } from "./PipelineBox";
import { BOX_SLICES, Group, same, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// 5 ─ Searchbars: one card, two bars (MESITA-4463, Pato: "merge all searchbars
// into one box"). The guest's Search bar and the Admin & Business bar (admin
// Single Place › Find, Business › Places) share one Save that writes both
// Name slices and nothing else.
/** "12×", "1,250×", "≈9.8M×": a ratio, readable at any size. */
function timesFmt(x: number): string {
  if (!Number.isFinite(x) || x < 0) return "—";
  if (x >= 1_000_000) {
    return `≈${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(x)}×`;
  }
  return `${Math.round(x).toLocaleString("en-US")}×`;
}

export function SearchbarsBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.searchbars);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const name = (p: Partial<DiscoveryConfig["name"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, name: { ...c.name, ...p } }));
  };
  const deep = (p: Partial<DiscoveryConfig["name"]["deep"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, name: { ...c.name, deep: { ...c.name.deep, ...p } } }));
  };
  const admin = (p: Partial<DiscoveryConfig["name"]["admin"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, name: { ...c.name, admin: { ...c.name.admin, ...p } } }));
  };
  const root = (popularityRoot: number) => {
    setOk(false);
    setCfg((c) => ({ ...c, params: { ...c.params, popularity: { ...c.params.popularity, root: popularityRoot } } }));
  };
  const a = cfg.name.admin;
  const dirty =
    cfg.params.popularity.root !== saved.params.popularity.root ||
    !same(cfg.name.deep, saved.name.deep) ||
    !same(cfg.name.admin, saved.name.admin) ||
    cfg.name.locations !== saved.name.locations ||
    cfg.name.idleSec !== saved.name.idleSec ||
    cfg.name.popularityFloor !== saved.name.popularityFloor;
  // The guest bar compares each Google place at the Popularity root
  // (`params.popularity.root`), edited in the field beside the floor
  // (MESITA-6210).
  const floor = cfg.name.popularityFloor;
  const floorExp = cfg.params.popularity.root;
  const floorReviews = Math.max(0, (Math.pow(floor, 1 / floorExp) - 1) / 4);
  // The field's one line, computed from its current value.
  const floorHint =
    floor <= 0
      ? "Off: Google's order."
      : Math.round(floorReviews) < 1
        ? "Only places with no reviews sort last."
        : `Places under about ${timesFmt(floorReviews).replace("×", "")} reviews at 4★ sort last.`;
  return (
    <SectionCard
      id="s-name"
      icon={<Search />}
      title="Search bars"
      subtitle="Finding a place by its name, through Google."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-6">
        <Group title="Guest Search bar">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <NumberField
              label="Wait before searching (s)"
              value={cfg.name.idleSec}
              min={NAME_IDLE_SEC_MIN}
              max={NAME_IDLE_SEC_MAX}
              decimals
              disabled={off}
              hint="Seconds without typing."
              onChange={(idleSec) => name({ idleSec })}
            />
            <NumberField
              label="Max Autocomplete rows"
              value={cfg.name.deep.autoCount}
              min={0}
              max={NAME_LANE_COUNT_MAX}
              disabled={off}
              hint="0 turns Autocomplete off."
              onChange={(autoCount) => deep({ autoCount })}
            />
            <NumberField
              label="Max Text Search rows"
              value={cfg.name.deep.googleCount}
              min={0}
              max={NAME_LANE_COUNT_MAX}
              disabled={off}
              hint="0 turns Text Search off."
              onChange={(googleCount) => deep({ googleCount })}
            />
            <SwitchRow
              label="Show Locations"
              checked={cfg.name.locations}
              pending={off}
              hint="Cities and regions in the results."
              onCheckedChange={(locations) => name({ locations })}
            />
            <NumberField
              label="Minimum Google"
              value={cfg.name.popularityFloor}
              min={NAME_POPULARITY_FLOOR_MIN}
              max={NAME_POPULARITY_FLOOR_MAX}
              decimals
              disabled={off}
              hint={`${floorHint} Google score = (1 + reviews × stars)^${floorExp}.`}
              onChange={(popularityFloor) => name({ popularityFloor })}
            />
            <NumberField
              label="Popularity root"
              value={cfg.params.popularity.root}
              min={POPULARITY_ROOT_MIN}
              max={POPULARITY_ROOT_MAX}
              decimals
              disabled={off}
              hint="The exponent of Google score: 0.33 is the cube root, 1 the plain count. Moves Minimum Google only; the Map, Home and Chat do not read it."
              onChange={root}
            />
          </div>
        </Group>
        <Group title="Admin & Business search">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <NumberField
              label="Max Autocomplete rows"
              value={a.autoCount}
              min={0}
              max={NAME_LANE_COUNT_MAX}
              disabled={off}
              hint="0 turns Autocomplete off in Find."
              onChange={(autoCount) => admin({ autoCount })}
            />
            <NumberField
              label="Max Text Search rows"
              value={a.textCount}
              min={1}
              max={NAME_ADMIN_TEXT_MAX}
              disabled={off}
              hint="At least 1: Find always runs Text Search."
              onChange={(textCount) => admin({ textCount })}
            />
            <SwitchRow
              label="Show results on an empty query"
              checked={a.emptyQuery}
              pending={off}
              hint="On: Find opens on every Mesita place. Off: it waits for a query."
              onCheckedChange={(emptyQuery) => admin({ emptyQuery })}
            />
          </div>
        </Group>
      </div>
      <Save editor={editor} dirty={dirty} />
      <HowItWorks
        pipeline="name"
        summary="How it works"
        explanation={
          <p>
            Google Autocomplete and Text Search answer; Mesita never searches its own places by name. On
            the guest bar the two answer together, merged with duplicates removed; Google places whose
            Google score (at exponent {floorExp}) is under Minimum Google sort after the rest and none are
            removed. Home, the Map and Chat never hide a place for its Google score. The Admin &amp; Business
            bar is Admin › Single Place › Find, and Business › Places when an owner claims their place: it
            keeps Google&apos;s own order (rows found by both sources first, then Text Search rank, then
            Autocomplete rank), with no Minimum Google and no Locations.{" "}
            Both bars run the Name pipeline. A Google hit Mesita holds shows as that Mesita place; a place
            neither source returns is not found. Closed places never show and a row must be one of
            Mesita&apos;s place types. On the guest bar a Location (a city, a region) shows with a location
            icon and moves the map; picking a place moves the map there and makes it the first card. The
            admin bar&apos;s Text Search column is Find&apos;s own call: Mesita&apos;s place types, not
            Discovery&apos;s active check. With &ldquo;Show results on an empty query&rdquo; on, Find opens on
            every Mesita place and Business › Places shows its first page, most reviewed first; a Google-only
            hit is added to Mesita when the owner taps Add and claim.
          </p>
        }
      />
    </SectionCard>
  );
}
