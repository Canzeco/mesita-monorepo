"use client";

// Settings › Places (MESITA-7366): four sections, one Save. Categories'
// limits, Creation and Updation, and Edition are three editors over the same
// app_config row, so the page holds the row's stamp: Save runs each changed
// editor in turn and hands the stamp one answers to the next. A section that
// did not load cannot become dirty, so it is never written (MESITA-737).

import { useState } from "react";
import { CardGroup, Notice, SaveBar } from "@/components/admin-ui";
import { EditionCards, useEditionEditor } from "../edition-config/EditionClient";
import type { EditionConfig, EditionLimits } from "../edition-config/catalog";
import type { CrenupPrompt, ModelRow } from "../enricher-config/actions";
import { CreationCards, useCrenupEditor } from "../enricher-config/CrenupClient";
import type { CrenupSettings } from "../enricher-config/crenup-guards";
import { UpdationView } from "../enricher-config/UpdationView";
import { FamiliesExplorer } from "./FamiliesExplorer";
import { FieldLimitsCard, useFieldLimits } from "./FieldLimitsCard";
import type { FamiliesMap, FieldLimits } from "./highlight";

const NO_ROW = { create: 0, enrich: 0, min: 0, max: 0 };
const NO_LIMITS: FieldLimits = { families: NO_ROW, presentation: NO_ROW, tags: NO_ROW };

function Section({ id, title, lede, children }: { id: string; title: string; lede: string; children: React.ReactNode }) {
  return (
    // The anchor clears the pinned jump row.
    <div id={id} className="scroll-mt-16">
      <CardGroup id={`${id}-h`} title={title} lede={lede}>
        {children}
      </CardGroup>
    </div>
  );
}

export function PlacesSettingsClient({
  map,
  mapError,
  limits,
  settings,
  settingsError,
  prompts,
  models,
  edition,
  editionLimits,
  editionError,
  updatedAt,
  faqs,
}: {
  map: FamiliesMap | null;
  mapError: string | null;
  limits: FieldLimits | null;
  settings: CrenupSettings;
  settingsError: string | null;
  prompts: CrenupPrompt[];
  models: ModelRow[];
  edition: EditionConfig;
  editionLimits: EditionLimits;
  editionError: string | null;
  /** The app_config row's stamp, the newest any of the three reads saw. */
  updatedAt: string | null;
  faqs: React.ReactNode;
}) {
  const limitsEditor = useFieldLimits(limits ?? NO_LIMITS);
  const crenup = useCrenupEditor(settings, settingsError);
  const editionEditor = useEditionEditor({
    initialConfig: edition,
    initialUpdatedAt: updatedAt,
    loadError: editionError,
    initialLimits: editionLimits,
  });
  const [stamp, setStamp] = useState(updatedAt);
  const [saving, setSaving] = useState(false);

  const editors = [limitsEditor, crenup, editionEditor];
  const dirty = editors.some((e) => e.dirty);
  const off = saving || crenup.pending || !!crenup.blocked;

  const save = async () => {
    setSaving(true);
    let next = stamp;
    for (const editor of editors) {
      if (!editor.dirty) continue;
      const r = await editor.save(next);
      // A refused section shows why and keeps its edits; the ones after it wait.
      if (!r.ok) break;
      next = r.updatedAt;
    }
    setStamp(next);
    setSaving(false);
  };

  return (
    <>
      {/* pb-24 keeps the last card clear of the pinned Save. */}
      <div className="flex flex-col gap-10 pb-24">
        <Section
          id="s-categories"
          title="Categories"
          lede="The Mesita Families, the Google categories Mesita allows and the Mesita Tags, and how many of each a place keeps."
        >
          {limits ? (
            <FieldLimitsCard editor={limitsEditor} />
          ) : (
            // Never hidden in silence (MESITA-6000): the Limits card needs
            // the limits admin-families-get returns.
            <Notice tone="error">The Limits could not be read, so their card is not shown. Reload to try again.</Notice>
          )}
          {map ? <FamiliesExplorer map={map} /> : <Notice tone="error">{mapError}</Notice>}
        </Section>

        <Section id="s-creation" title="Creation" lede="How a new place becomes a profile, and who may add one.">
          {crenup.blocked ? (
            <Notice tone="error">
              The settings did not load, so the values below are defaults and cannot be saved. {crenup.blocked}
            </Notice>
          ) : null}
          <CreationCards
            settings={crenup.settings}
            patch={crenup.patch}
            off={off}
            prompts={prompts}
            models={models}
            pipelineCost={crenup.pipelineCost}
          />
        </Section>

        <Section id="s-updation" title="Updation" lede="When a profile refreshes, and what each refresh fetches.">
          <UpdationView
            settings={crenup.settings}
            patch={crenup.patch}
            pending={saving || crenup.pending}
            blocked={!!crenup.blocked}
            rebuildCost={crenup.pipelineCost}
          />
        </Section>

        <Section id="s-edition" title="Edition" lede="The rules for what a person changes by hand.">
          <EditionCards editor={editionEditor} />
        </Section>

        {faqs}
      </div>

      <SaveBar
        loadError={null}
        dirty={dirty}
        ok={!dirty && editors.some((e) => e.ok)}
        pending={saving}
        lastChanged={stamp}
        error={limitsEditor.error ?? crenup.error ?? (editionEditor.loadBlocked ? null : editionEditor.error)}
        onDiscard={() => editors.forEach((e) => e.discard())}
        onSave={save}
      />
    </>
  );
}
