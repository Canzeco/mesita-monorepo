"use client";

import { Users } from "lucide-react";
import { NumberCell, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  SOCIAL_FEED_BOUNDS,
  SOCIAL_FEED_KEYS,
  SOCIAL_FEED_LABELS,
  type DiscoveryConfig,
  type SocialConfig,
} from "./catalog";
import { BOX_SLICES, same, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// Social ───────────────────────────────────────────────────────────────
// One row, one column a number (MESITA-7417, Pato: "ponlos en un row, con
// columnas"): the Social feed's ranking and Batch Size. A place's card names its
// three newest likes, with no number (MESITA-7428). What each number does
// is in the FAQs. One Save sends `social` whole; the server merges it and
// refuses a number outside its bounds.
const COLUMNS = SOCIAL_FEED_KEYS.map((key) => ({
  key,
  label: SOCIAL_FEED_LABELS[key],
  min: SOCIAL_FEED_BOUNDS[key].min,
  max: SOCIAL_FEED_BOUNDS[key].max,
  decimals: SOCIAL_FEED_BOUNDS[key].decimals > 0,
}));

export function SocialDiscoveryBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.social);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = !same(cfg.social, saved.social);
  const set = (patch: Partial<SocialConfig>) => {
    setOk(false);
    setCfg((c) => ({ ...c, social: { ...c.social, ...patch } }));
  };
  return (
    <SectionCard
      id="s-social"
      icon={<Users />}
      title="Social"
      subtitle="How the Social feed on Home is ordered. User Relevance has no effect until Mesita has Instagram follower counts."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <Table>
        <THead>
          <Tr>
            {COLUMNS.map(({ key, label, min, max }) => (
              <Th key={key} numeric className="align-bottom whitespace-normal">
                <span className="block">{label}</span>
                <span className="text-muted-foreground type-meta block font-normal tabular-nums">
                  {min}–{max.toLocaleString("en-US")}
                </span>
              </Th>
            ))}
          </Tr>
        </THead>
        <TBody>
          <Tr>
            {COLUMNS.map(({ key, label, min, max, decimals }) => (
              <Td key={key} numeric>
                <NumberCell
                  ariaLabel={label}
                  value={cfg.social[key]}
                  min={min}
                  max={max}
                  decimals={decimals}
                  disabled={off}
                  onChange={(v) => set({ [key]: v })}
                  className="ml-auto"
                />
              </Td>
            ))}
          </Tr>
        </TBody>
      </Table>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}
