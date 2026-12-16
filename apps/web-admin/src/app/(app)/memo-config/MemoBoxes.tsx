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
import { BOX_SLICES, same, Save, unsaved, useDiscoveryEditor } from "../filters-config/PipelineBoxes";

/** Who Memo is and how it talks (`chat.prompt`). Empty = the voice in code,
 *  which the server sends so the page keeps no copy of it. */
export function MemoVoiceBox({
  defaultVoice,
  ...seed
}: ConfigSeed<DiscoveryConfig> & { defaultVoice: string | null }) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.memoVoice);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = !same(cfg.chat, saved.chat);
  const prompt = cfg.chat.prompt;
  const set = (next: string) => {
    setOk(false);
    setCfg((c) => ({ ...c, chat: { prompt: next } }));
  };
  return (
    <SectionCard
      id="s-voice"
      icon={<MessageCircle />}
      title="Voice"
      subtitle="Who Memo is and how it talks."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-4">
        <TextAreaField
          label="Memo's voice"
          value={prompt}
          rows={10}
          maxLength={CHAT_PROMPT_MAX}
          disabled={off}
          placeholder="Empty: Memo uses Mesita's own voice."
          hint={`Leave it empty to use Mesita's own voice. ${prompt.length.toLocaleString("en-US")} of ${CHAT_PROMPT_MAX.toLocaleString("en-US")} characters.`}
          onChange={set}
        />
        {defaultVoice ? (
          <Collapsible summary="Mesita's own voice">
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{defaultVoice}</p>
            {prompt.trim() === "" ? (
              <Button tone="secondary" className="mt-4" disabled={off} onClick={() => set(defaultVoice)}>
                Start from this
              </Button>
            ) : null}
          </Collapsible>
        ) : null}
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}

/** What a search hands Memo (`deep`). */
export function MemoSearchBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.memoSearch);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = !same(cfg.deep, saved.deep);
  const set = (patch: Partial<DiscoveryConfig["deep"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, deep: { ...c.deep, ...patch } }));
  };
  return (
    <SectionCard
      id="s-search"
      icon={<MapPin />}
      title="Search"
      subtitle="What Memo gets to choose from when it looks for a place."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <NumberField
          label="Places per search"
          value={cfg.deep.limit}
          min={DEEP_LIMIT_MIN}
          max={DEEP_LIMIT_MAX}
          disabled={off}
          hint="How many places each search hands Memo. It still names at most 3."
          onChange={(limit) => set({ limit })}
        />
        <NumberField
          label="Lowest match"
          value={cfg.deep.minSimilarity}
          min={0}
          max={1}
          decimals
          disabled={off}
          hint="How close a place's description must be to what the guest asked for. 0 drops none."
          onChange={(minSimilarity) => set({ minSimilarity })}
        />
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}
