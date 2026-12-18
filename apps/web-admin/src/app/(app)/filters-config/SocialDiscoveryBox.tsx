"use client";

import { Users } from "lucide-react";
import { NumberCell, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  SOCIAL_FEED_BOUNDS,
  SOCIAL_FEED_LABELS,
  SOCIAL_LATEST_EVENTS_MAX,
  SOCIAL_LATEST_EVENTS_MIN,
  SOCIAL_LIKES_BOUNDS,
  SOCIAL_LIKES_LABELS,
  type DiscoveryConfig,
  type SocialConfig,
  type SocialFeedKey,
  type SocialLikesKey,
} from "./catalog";
import { BOX_SLICES, same, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// Social ───────────────────────────────────────────────────────────────
// One row, one column a number (MESITA-7417, Pato: "ponlos en un row, con
// columnas"): the Social feed's length and ranking first, then the ranking of
// a place's likes on Home. What each number does is in the FAQs. One Save
// sends `social` whole; the server merges it and refuses a number outside its
// bounds.
type Column = { key: keyof SocialConfig; label: string; min: number; max: number; decimals: boolean };

const feed = (key: SocialFeedKey): Column => ({
  key,
  label: SOCIAL_FEED_LABELS[key],
  min: SOCIAL_FEED_BOUNDS[key].min,
  max: SOCIAL_FEED_BOUNDS[key].max,
  decimals: SOCIAL_FEED_BOUNDS[key].decimals > 0,
});
const likes = (key: SocialLikesKey): Column => ({
  key,
  label: SOCIAL_LIKES_LABELS[key],
  ...SOCIAL_LIKES_BOUNDS[key],
  decimals: false,
});

const COLUMNS: readonly Column[] = [
  {
    key: "latestEvents",
    label: "Latest events shown",
    min: SOCIAL_LATEST_EVENTS_MIN,
    max: SOCIAL_LATEST_EVENTS_MAX,
    decimals: false,
  },
  feed("feedHalfKm"),
  feed("feedDistanceExp"),
  feed("feedHalfLifeHours"),
  likes("halfLifeHours"),
  likes("followerCap"),
  likes("unknownFollowers"),
];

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
      subtitle="The Social feed on Home, and whose likes show on a place."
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
