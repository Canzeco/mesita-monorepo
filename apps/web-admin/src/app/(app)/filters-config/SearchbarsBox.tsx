"use client";

import { Search } from "lucide-react";
import { NumberField, SectionCard } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import { NAME_IDLE_SEC_MAX, NAME_IDLE_SEC_MIN, type DiscoveryConfig } from "./catalog";
import { BOX_SLICES, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// Search bars: one number, the guest bar's wait. The row caps, locations and
// the empty Business search are obvious, so they are not offered (Pato,
// 2026-12-18, MESITA-7448); the stored `name` values still apply, and a save
// sends them back as loaded.

export function SearchbarsBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.searchbars);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const dirty = cfg.name.idleSec !== saved.name.idleSec;
  return (
    <SectionCard
      id="s-name"
      icon={<Search />}
      title="Search bars"
      subtitle="Finding a place by its name, through Google."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <NumberField
          label="Wait before searching (s)"
          value={cfg.name.idleSec}
          min={NAME_IDLE_SEC_MIN}
          max={NAME_IDLE_SEC_MAX}
          decimals
          disabled={pending || loadBlocked}
          hint="Seconds without typing, in the guest's bar."
          onChange={(idleSec) => {
            setOk(false);
            setCfg((c) => ({ ...c, name: { ...c.name, idleSec } }));
          }}
        />
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}
