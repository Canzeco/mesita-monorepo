"use client";

// Edition (MESITA-6908, cut down in MESITA-6947): the rules for what a person
// changes by hand. Two cards and one Save: the two safety checks and the
// limits. The Refused kinds card left (MESITA-7319): the stored kinds, or the
// server's four defaults, keep being refused. No log of any kind: a Settings page holds
// settings only (Pato, 2026-12-14). The save sends only the keys that changed
// with the stamp the page loaded; a stale stamp is refused 409 and nothing is
// written. `dirty` gates on loadError, so a failed read can never overwrite
// the live settings (MESITA-737).

import { useMemo, useState } from "react";
import { Ruler, ShieldCheck } from "lucide-react";
import { FaqCard, Notice, NumberField, SectionCard, SwitchRow } from "@/components/admin-ui";
import { SaveRow } from "@/components/admin-ui/config";
import { useConfigEditor } from "@/components/admin-ui/use-config-editor";
import { getEditionConfig, updateEditionConfig } from "./actions";
import {
  changedKeys,
  type EditionConfig,
  type EditionLimits,
  type NumberKey,
} from "./catalog";
import { EDITION_FAQS } from "./faqs";

export function EditionClient({
  initialConfig,
  initialUpdatedAt,
  loadError,
  initialLimits,
}: {
  initialConfig: EditionConfig;
  initialUpdatedAt: string | null;
  loadError: string | null;
  initialLimits: EditionLimits;
}) {
  const [limits, setLimits] = useState(initialLimits);
  const { cfg, setCfg, saved, setOk, pending, error, loadBlocked, ok, updatedAt, saveWith } = useConfigEditor({
    initialConfig,
    initialUpdatedAt,
    loadError,
    load: getEditionConfig,
    onLoaded: (r) => setLimits(r.limits),
  });

  const changes = useMemo(() => changedKeys(cfg, saved), [cfg, saved]);
  const dirty = Object.keys(changes).length > 0;
  const patch = (next: Partial<EditionConfig>) => {
    setCfg((c) => ({ ...c, ...next }));
    setOk(false);
  };
  const number = (key: NumberKey, label: string) => (
    <NumberField
      label={label}
      value={cfg[key]}
      min={limits[key].min}
      max={limits[key].max}
      disabled={pending}
      onChange={(v) => patch({ [key]: v } as Partial<EditionConfig>)}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <SectionCard icon={<ShieldCheck />} title="Safety checks" subtitle="OpenAI checks a hand edit before it is saved.">
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <SwitchRow
            label="Check photos"
            hint="A place's photos and a guest's profile photo."
            checked={cfg.check_photos}
            pending={pending}
            onCheckedChange={(check_photos) => patch({ check_photos })}
          />
          <SwitchRow
            label="Check text"
            hint="A place's Presentation and menu names, and a guest's name."
            checked={cfg.check_text}
            pending={pending}
            onCheckedChange={(check_text) => patch({ check_text })}
          />
        </div>
      </SectionCard>

      <SectionCard icon={<Ruler />} title="Limits" subtitle="A hand save over a limit is refused.">
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {number("max_photo_mb", "Photo size · MB")}
          {number("max_gallery_photos", "Gallery photos")}
          {number("max_description_chars", "Description · characters")}
          {number("max_tags", "Tags")}
          {number("max_families", "Families")}
          {number("max_guest_name_chars", "Guest name · characters")}
          {number("instagram_photo_gap_minutes", "Instagram photo wait · minutes")}
        </div>
      </SectionCard>

      <SaveRow
        pending={pending}
        dirty={dirty}
        ok={ok}
        onClick={() => saveWith(() => updateEditionConfig(changes, updatedAt))}
        loadError={loadBlocked ? (error ?? "Failed to load Edition settings") : null}
      />
      {error && <Notice>{error}</Notice>}

      <FaqCard items={EDITION_FAQS} />
    </div>
  );
}
