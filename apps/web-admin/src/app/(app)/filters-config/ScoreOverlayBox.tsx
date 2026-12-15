"use client";

import { Gauge } from "lucide-react";
import { SectionCard, SwitchRow } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import type { DiscoveryConfig } from "./catalog";
import { BOX_SLICES, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// Score overlay ────────────────────────────────────────────────────────
// Home's temporary score numbers on each row's photo (MESITA-4449), on or
// off (MESITA-4757, Pato: "toggle if show score data on top of images or if
// not show it"); off by default (MESITA-6748). Display only: no rank changes. A Save moves the config
// stamp, so Home drops its cached order and the next load reads it.
export function ScoreOverlayBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.scoreOverlay);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = cfg.general.showScores !== saved.general.showScores;
  return (
    <SectionCard
      id="s-scores"
      icon={<Gauge />}
      title="Score overlay"
      subtitle="Home: each place's score numbers on top of its photo."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4">
        <SwitchRow
          label="Show scores on photos"
          checked={cfg.general.showScores}
          pending={off}
          hint="Off by default. Lane, Proximity, Google, Foursquare, Timing, Premier and Final on the phone's Home photos. Ranking does not change."
          onCheckedChange={(showScores) => {
            setOk(false);
            setCfg((c) => ({ ...c, general: { ...c.general, showScores } }));
          }}
        />
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}
