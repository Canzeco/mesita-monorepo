"use client";

// Settings › Places (MESITA-7366): four sections, one Save. Categories'
// limits, Creation and Updation, and Edition are three editors over the same
// app_config row, so the page holds the row's stamp: the page's one Save runs
// each changed editor in turn and each sends the stamp the one before was
// answered. A section that did not load is never written (MESITA-737).

import { useRef } from "react";
import { CardGroup, Notice, usePageSave } from "@/components/admin-ui";
import { EditionCards, useEditionEditor } from "../edition-config/EditionClient";
import type { EditionConfig, EditionLimits } from "../edition-config/catalog";
import type { CrenupPrompt, ModelRow } from "../enricher-config/actions";
import { CreationCards, type SectionSaved, useCrenupEditor } from "../enricher-config/CrenupClient";
import type { CrenupSettings } from "../enricher-config/crenup-guards";
import { UpdationView } from "../enricher-config/UpdationView";
import { FamiliesExplorer } from "./FamiliesExplorer";
import { FieldLimitsCard, useFieldLimits } from "./FieldLimitsCard";
import type { FamiliesMap, FieldLimits } from "./highlight";

const NO_ROW = { create: 0, enrich: 0, min: 0, max: 0 };
const NO_LIMITS: FieldLimits = { families: NO_ROW, presentation: NO_ROW, tags: NO_ROW };

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <div id={id} className="scroll-mt-16">
      <CardGroup id={`${id}-h`} title={title}>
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
}) {
  const limitsEditor = useFieldLimits(limits ?? NO_LIMITS);
  const crenup = useCrenupEditor(settings, settingsError);
  const editionEditor = useEditionEditor({
    initialConfig: edition,
    initialUpdatedAt: updatedAt,
    loadError: editionError,
    initialLimits: editionLimits,
  });
  // The stamp the next write sends: each one answers a newer one.
  const stamp = useRef(updatedAt);
  const save = async (send: (stamp: string | null) => Promise<SectionSaved>) => {
    const r = await send(stamp.current);
    if (r.ok) stamp.current = r.updatedAt;
    return r;
  };
  const saving = usePageSave("Limits", {
    dirty: limitsEditor.dirty,
    blocked: !limits,
    discard: limitsEditor.discard,
    save: () => save(limitsEditor.save),
  });
  usePageSave("Creation and Updation", {
    dirty: crenup.dirty,
    blocked: !!crenup.blocked,
    discard: crenup.discard,
    save: () => save(crenup.save),
  });
  usePageSave("Edition", {
    dirty: editionEditor.dirty,
    blocked: editionEditor.loadBlocked,
    discard: editionEditor.discard,
    save: () => save(editionEditor.save),
  });
  const off = saving || !!crenup.blocked;

  return (
      <div className="flex flex-col gap-ds-3xl">
        <Section id="s-categories" title="Categories">
          {limits ? (
            <FieldLimitsCard editor={{ ...limitsEditor, pending: saving }} />
          ) : (
            // Never hidden in silence (MESITA-6000): the Limits card needs
            // the limits admin-families-get returns.
            <Notice tone="error">The Limits could not be read, so their card is not shown. Reload to try again.</Notice>
          )}
          {map ? <FamiliesExplorer map={map} /> : <Notice tone="error">{mapError}</Notice>}
        </Section>

        <Section id="s-creation" title="Creation">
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

        <Section id="s-updation" title="Updation">
          <UpdationView
            settings={crenup.settings}
            patch={crenup.patch}
            pending={saving}
            blocked={!!crenup.blocked}
            rebuildCost={crenup.pipelineCost}
          />
        </Section>

        <Section id="s-edition" title="Edition">
          <EditionCards editor={{ ...editionEditor, pending: saving }} />
        </Section>
      </div>
  );
}
