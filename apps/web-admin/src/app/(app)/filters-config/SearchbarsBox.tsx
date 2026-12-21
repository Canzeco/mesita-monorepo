"use client";

import { Search } from "lucide-react";
import { NumberField, SectionCard } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import { NAME_IDLE_SEC_MAX, NAME_IDLE_SEC_MIN, type DiscoveryConfig } from "./catalog";
import { BOX_SLICES, LoadNotice, useDiscoveryBox } from "./PipelineBoxes";

// Search bars: one number, the guest bar's wait. The row caps, locations and
// the empty Business search are obvious, so they are not offered (Pato,
// 2026-12-18, MESITA-7448); the stored `name` values still apply, and a save
// sends them back as loaded.

export function SearchbarsBox(seed: ConfigSeed<DiscoveryConfig>) {
  const { cfg, setCfg, off, loadError } = useDiscoveryBox("Search bars", seed, BOX_SLICES.searchbars, (cfg, saved) => cfg.name.idleSec !== saved.name.idleSec);
  return (
    <SectionCard
      id="s-name"
      icon={<Search />}
      title="Search bars"
      className="scroll-mt-20"
    >
      <LoadNotice error={loadError} />
      <div className="grid gap-ds-md sm:grid-cols-2 lg:grid-cols-3">
        <NumberField
          label="Wait before searching (s)"
          value={cfg.name.idleSec}
          min={NAME_IDLE_SEC_MIN}
          max={NAME_IDLE_SEC_MAX}
          decimals
          disabled={off}
          onChange={(idleSec) => setCfg((c) => ({ ...c, name: { ...c.name, idleSec } }))}
        />
      </div>
    </SectionCard>
  );
}
