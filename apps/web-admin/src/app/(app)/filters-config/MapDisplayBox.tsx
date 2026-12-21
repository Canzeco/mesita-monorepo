"use client";

import { MapPin } from "lucide-react";
import { NumberField, SectionCard } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  MAP_DOTS_SHOWN_MAX,
  MAP_DOTS_SHOWN_MIN,
  MAP_PLACES_SHOWN_MAX,
  MAP_PLACES_SHOWN_MIN,
  MAP_RELOAD_IDLE_SEC_MAX,
  MAP_RELOAD_IDLE_SEC_MIN,
  MAP_RELOAD_MIN_VIEWPORT_PCT_MAX,
  MAP_RELOAD_MIN_VIEWPORT_PCT_MIN,
  type DiscoveryConfig,
} from "./catalog";
import { BOX_SLICES, Group, LoadNotice, useDiscoveryBox } from "./PipelineBoxes";

// Map ──────────────────────────────────────────────────────────────────────
// How many places the map marks and when it reloads (MESITA-7432: the pins
// and marks left the Feeds card). Its ranking is the Map row in Feeds.
const MAP_KEYS = ["placesShown", "dotsShown", "reloadIdleSec", "reloadMinViewportPct"] as const;

export function MapDisplayBox(seed: ConfigSeed<DiscoveryConfig>) {
  const { cfg, setCfg, off, loadError } = useDiscoveryBox("Map", seed, BOX_SLICES.map, (cfg, saved) => MAP_KEYS.some((k) => cfg.map[k] !== saved.map[k]));
  const map = (p: Partial<DiscoveryConfig["map"]>) => {
    setCfg((c) => ({ ...c, map: { ...c.map, ...p } }));
  };
  return (
    <SectionCard
      id="s-map"
      icon={<MapPin />}
      title="Map"
      className="scroll-mt-20"
    >
      <LoadNotice error={loadError} />
      <div className="flex flex-col gap-ds-2xl">
        <Group title="Places">
          <div className="grid gap-ds-md sm:grid-cols-2">
            <NumberField
              label="Most pins shown"
              value={cfg.map.placesShown}
              min={MAP_PLACES_SHOWN_MIN}
              max={MAP_PLACES_SHOWN_MAX}
              disabled={off}
              onChange={(placesShown) => map({ placesShown })}
            />
            <NumberField
              label="Most marks shown (pins + dots)"
              value={cfg.map.dotsShown}
              min={MAP_DOTS_SHOWN_MIN}
              max={MAP_DOTS_SHOWN_MAX}
              disabled={off}
              onChange={(dotsShown) => map({ dotsShown })}
            />
          </div>
        </Group>
        <Group title="Reload">
          <div className="grid gap-ds-md sm:grid-cols-2">
            <NumberField
              label="Reload after the map rests (s)"
              value={cfg.map.reloadIdleSec}
              min={MAP_RELOAD_IDLE_SEC_MIN}
              max={MAP_RELOAD_IDLE_SEC_MAX}
              decimals
              disabled={off}
              onChange={(reloadIdleSec) => map({ reloadIdleSec })}
            />
            <NumberField
              label="Min map move to reload (% of screen)"
              value={cfg.map.reloadMinViewportPct}
              min={MAP_RELOAD_MIN_VIEWPORT_PCT_MIN}
              max={MAP_RELOAD_MIN_VIEWPORT_PCT_MAX}
              decimals
              disabled={off}
              onChange={(reloadMinViewportPct) => map({ reloadMinViewportPct })}
            />
          </div>
        </Group>
      </div>
    </SectionCard>
  );
}
