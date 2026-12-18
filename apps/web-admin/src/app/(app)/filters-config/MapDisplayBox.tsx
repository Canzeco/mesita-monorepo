"use client";

import { MapPin } from "lucide-react";
import { NumberField, SectionCard } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  MAP_MIN_POPULARITY_MAX,
  MAP_MIN_REVIEWS_MAX,
  MAP_RELOAD_IDLE_SEC_MAX,
  MAP_RELOAD_IDLE_SEC_MIN,
  MAP_RELOAD_MIN_VIEWPORT_PCT_MAX,
  MAP_RELOAD_MIN_VIEWPORT_PCT_MIN,
  MIN_RATING_MAX,
  type DiscoveryConfig,
} from "./catalog";
import { BOX_SLICES, Group, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// 4 ─ Map display ──────────────────────────────────────────────────────────
// Reload timing only: the pins and marks are in Feeds › Map (MESITA-5276).
// Place floors (MESITA-7327): the three stored floors had no control.
const MAP_DISPLAY = ["reloadIdleSec", "reloadMinViewportPct", "minRating", "minReviews", "minPopularity"] as const;

export function MapDisplayBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.mapDisplay);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const map = (p: Partial<DiscoveryConfig["map"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, map: { ...c.map, ...p } }));
  };
  const dirty = MAP_DISPLAY.some((k) => cfg.map[k] !== saved.map[k]);
  return (
    <SectionCard
      id="s-map"
      icon={<MapPin />}
      title="Map"
      subtitle="When the Search map reloads, and the least a place needs to be on Mesita. How many places the map marks is in Feeds › Map."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="flex flex-col gap-6">
        <Group title="Reload">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label="Reload after the map rests (s)"
              value={cfg.map.reloadIdleSec}
              min={MAP_RELOAD_IDLE_SEC_MIN}
              max={MAP_RELOAD_IDLE_SEC_MAX}
              decimals
              disabled={off}
              hint="At most one reload in this many seconds."
              onChange={(reloadIdleSec) => map({ reloadIdleSec })}
            />
            <NumberField
              label="Min map move to reload (% of screen)"
              value={cfg.map.reloadMinViewportPct}
              min={MAP_RELOAD_MIN_VIEWPORT_PCT_MIN}
              max={MAP_RELOAD_MIN_VIEWPORT_PCT_MAX}
              decimals
              disabled={off}
              hint="0 = any move reloads."
              onChange={(reloadMinViewportPct) => map({ reloadMinViewportPct })}
            />
          </div>
        </Group>
        <Group title="Place floors">
          <div className="grid gap-3 sm:grid-cols-3">
            <NumberField
              label="Min Google stars"
              value={cfg.map.minRating}
              min={0}
              max={MIN_RATING_MAX}
              decimals
              disabled={off}
              hint="0 = off."
              onChange={(minRating) => map({ minRating })}
            />
            <NumberField
              label="Min Google reviews"
              value={cfg.map.minReviews}
              min={0}
              max={MAP_MIN_REVIEWS_MAX}
              disabled={off}
              hint="0 = off."
              onChange={(minReviews) => map({ minReviews })}
            />
            <NumberField
              label="Min Popularity"
              value={cfg.map.minPopularity}
              min={0}
              max={MAP_MIN_POPULARITY_MAX}
              decimals
              disabled={off}
              hint="0 = off. From 0 to 1."
              onChange={(minPopularity) => map({ minPopularity })}
            />
          </div>
        </Group>
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}
