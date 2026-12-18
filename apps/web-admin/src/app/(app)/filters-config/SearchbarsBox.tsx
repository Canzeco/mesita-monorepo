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
  type DiscoveryConfig,
} from "./catalog";
import { BOX_SLICES, Group, same, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// 5 ─ Searchbars: one card, two bars (MESITA-4463, Pato: "merge all searchbars
// into one box"). The guest's Search bar and the Admin & Business bar (admin
// Places › Find, Business › Places) share one Save that writes both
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
  const a = cfg.name.admin;
  const dirty =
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
      <div className="flex flex-col gap-6">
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
    </SectionCard>
  );
}
