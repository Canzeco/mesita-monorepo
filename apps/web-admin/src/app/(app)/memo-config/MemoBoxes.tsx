"use client";

import { MapPin, MessageCircle } from "lucide-react";

import { Button, Collapsible, NumberField, SectionCard, TextAreaField } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  CHAT_PROMPT_MAX,
  DEEP_LIMIT_MAX,
  DEEP_LIMIT_MIN,
  type DiscoveryConfig,
} from "../filters-config/catalog";
import { BOX_SLICES, same, LoadNotice, useDiscoveryBox } from "../filters-config/PipelineBoxes";

/** Who Memo is and how it talks (`chat.prompt`). Empty = the voice in code,
 *  which the server sends so the page keeps no copy of it. */
export function MemoVoiceBox({
  defaultVoice,
  ...seed
}: ConfigSeed<DiscoveryConfig> & { defaultVoice: string | null }) {
  const { cfg, setCfg, off, loadError } = useDiscoveryBox("Voice", seed, BOX_SLICES.memoVoice, (cfg, saved) => !same(cfg.chat, saved.chat));
  const prompt = cfg.chat.prompt;
  const set = (next: string) => {
    setCfg((c) => ({ ...c, chat: { prompt: next } }));
  };
  return (
    <SectionCard
      id="s-voice"
      icon={<MessageCircle />}
      title="Voice"
      className="scroll-mt-20"
    >
      <LoadNotice error={loadError} />
      <div className="flex flex-col gap-ds-lg">
        <TextAreaField
          label="Memo's voice"
          value={prompt}
          rows={10}
          maxLength={CHAT_PROMPT_MAX}
          disabled={off}
          hint={`${prompt.length.toLocaleString("en-US")} of ${CHAT_PROMPT_MAX.toLocaleString("en-US")} characters.`}
          onChange={set}
        />
        {defaultVoice ? (
          <Collapsible summary="Mesita's own voice">
            <p className="text-ds-subhead leading-relaxed whitespace-pre-wrap">{defaultVoice}</p>
            {prompt.trim() === "" ? (
              <Button tone="secondary" className="mt-ds-lg" disabled={off} onClick={() => set(defaultVoice)}>
                Start from this
              </Button>
            ) : null}
          </Collapsible>
        ) : null}
      </div>
    </SectionCard>
  );
}

/** What a search hands Memo (`deep`). */
export function MemoSearchBox(seed: ConfigSeed<DiscoveryConfig>) {
  const { cfg, setCfg, off, loadError } = useDiscoveryBox("Search", seed, BOX_SLICES.memoSearch, (cfg, saved) => !same(cfg.deep, saved.deep));
  const set = (patch: Partial<DiscoveryConfig["deep"]>) => {
    setCfg((c) => ({ ...c, deep: { ...c.deep, ...patch } }));
  };
  return (
    <SectionCard
      id="s-search"
      icon={<MapPin />}
      title="Search"
      className="scroll-mt-20"
    >
      <LoadNotice error={loadError} />
      <div className="grid gap-ds-md sm:grid-cols-2">
        <NumberField
          label="Places per search"
          value={cfg.deep.limit}
          min={DEEP_LIMIT_MIN}
          max={DEEP_LIMIT_MAX}
          disabled={off}
          onChange={(limit) => set({ limit })}
        />
        <NumberField
          label="Lowest match"
          value={cfg.deep.minSimilarity}
          min={0}
          max={1}
          decimals
          disabled={off}
          onChange={(minSimilarity) => set({ minSimilarity })}
        />
      </div>
    </SectionCard>
  );
}
