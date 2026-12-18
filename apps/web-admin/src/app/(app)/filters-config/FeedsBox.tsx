"use client";

import { ListOrdered } from "lucide-react";
import { NumberCell, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import { FEED_BOUNDS, type DiscoveryConfig, type FeedField, type FeedParams } from "./catalog";
import { FEED_KEYS, FEEDS, type FeedKey } from "./discovery-feeds";
import { BOX_SLICES, Meta, same, Save, unsaved, useDiscoveryEditor } from "./PipelineBoxes";

// Feeds ───────────────────────────────────────────────────────────────────
// One table (MESITA-7432, Pato: "Build the table"): a row per list a guest
// sees, the same ten numbers on every row, and every cell acts. It replaced
// the Lanes and Feeds cards. One Save sends the whole table.
const COLUMNS: readonly { key: FeedField; label: string }[] = [
  { key: "halfKm", label: "Half distance (km)" },
  { key: "distance", label: "Distance" },
  { key: "timing", label: "Timing" },
  { key: "google", label: "Google" },
  { key: "foursquare", label: "Foursquare" },
  { key: "commerce", label: "Commerce" },
  { key: "premier", label: "Premier ×" },
  { key: "premierEvery", label: "Premier every" },
  { key: "temperature", label: "Temperature" },
  { key: "batch", label: "Batch" },
];

export function FeedsBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.feeds);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = !same(cfg.params.feeds, saved.params.feeds);
  const set = (feed: FeedKey, patch: Partial<FeedParams>) => {
    setOk(false);
    setCfg((c) => ({
      ...c,
      params: { ...c.params, feeds: { ...c.params.feeds, [feed]: { ...c.params.feeds[feed], ...patch } } },
    }));
  };
  return (
    <SectionCard
      id="s-feeds"
      icon={<ListOrdered />}
      title="Feeds"
      subtitle="How each list of places is ordered, one row per list."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="flex flex-col gap-3">
        <Table>
          <THead>
            <Tr>
              <Th sticky className="align-bottom">Feed</Th>
              {COLUMNS.map(({ key, label }) => (
                <Th key={key} numeric className="align-bottom whitespace-normal">
                  <span className="block">{label}</span>
                  <span className="text-muted-foreground type-meta block font-normal tabular-nums">
                    {FEED_BOUNDS[key].min}–{FEED_BOUNDS[key].max}
                  </span>
                </Th>
              ))}
            </Tr>
          </THead>
          <TBody>
            {FEED_KEYS.map((feed) => (
              <Tr key={feed}>
                <Td sticky className="min-w-36 font-medium">
                  {FEEDS[feed].name}
                  <span className="text-muted-foreground type-meta block font-normal">{FEEDS[feed].where}</span>
                </Td>
                {COLUMNS.map(({ key, label }) => (
                  <Td key={key} numeric>
                    <NumberCell
                      ariaLabel={`${FEEDS[feed].name}, ${label}`}
                      value={cfg.params.feeds[feed][key]}
                      min={FEED_BOUNDS[key].min}
                      max={FEED_BOUNDS[key].max}
                      decimals={FEED_BOUNDS[key].decimals > 0}
                      disabled={off}
                      onChange={(v) => set(feed, { [key]: v })}
                      className="ml-auto"
                    />
                  </Td>
                ))}
              </Tr>
            ))}
          </TBody>
        </Table>
        <Meta>
          0 turns a number off, and Premier × 1 is off too. Half distance counts only when Distance is above 0.
        </Meta>
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}
