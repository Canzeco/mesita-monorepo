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
import { BOX_SLICES, Group, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// Map ──────────────────────────────────────────────────────────────────────
// How many places the map marks and when it reloads (MESITA-7432: the pins
// and marks left the Feeds card). Its ranking is the Map row in Feeds.
const MAP_KEYS = ["placesShown", "dotsShown", "reloadIdleSec", "reloadMinViewportPct"] as const;

export function MapDisplayBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.map);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const map = (p: Partial<DiscoveryConfig["map"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, map: { ...c.map, ...p } }));
  };
  const dirty = MAP_KEYS.some((k) => cfg.map[k] !== saved.map[k]);
  return (
    <SectionCard
      id="s-map"
      icon={<MapPin />}
      title="Map"
      subtitle="How many places the Search map marks, and when it reloads."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="flex flex-col gap-6">
        <Group title="Places">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label="Most pins shown"
              value={cfg.map.placesShown}
              min={MAP_PLACES_SHOWN_MIN}
              max={MAP_PLACES_SHOWN_MAX}
              disabled={off}
              hint="Full pins, each with a card in the carousel."
              onChange={(placesShown) => map({ placesShown })}
            />
            <NumberField
              label="Most marks shown (pins + dots)"
              value={cfg.map.dotsShown}
              min={MAP_DOTS_SHOWN_MIN}
              max={MAP_DOTS_SHOWN_MAX}
              disabled={off}
              hint="Past the pins, the next places are small dots with no card."
              onChange={(dotsShown) => map({ dotsShown })}
            />
          </div>
        </Group>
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
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}
