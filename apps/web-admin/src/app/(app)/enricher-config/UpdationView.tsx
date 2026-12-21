"use client";

// UPDATION (MESITA-3939): three cards, one anatomy, cheapest first. Each box
// holds its controls; the explanations live in UPDATION_FAQS (MESITA-5324).
//   Fast Update · Deep Update · Rebuild
// Each card says who it runs on, what it costs, what it refreshes and when it
// runs. Rebuild (MESITA-6926) runs the build again with the
// settings that live under Create on Creation: its step chips link there
// rather than repeat them. It has one number, every M views; Create already
// ran the whole pipeline, so there is no "first after".

import { Layers, RefreshCw, Zap } from "lucide-react";
import {
  Chip,
  Collapsible,
  NumberField,
  SectionCard,
  SwitchRow,
} from "@/components/admin-ui";
import { FlowEstimate } from "./blocks";
import type { CostEstimate } from "./cost-model";
import type { CrenupSettings } from "./crenup-guards";
import {
  UPDATION_LEVELS,
  viewsLine,
  type UpdationLevel,
  type UpdationLevelId,
} from "./crenup-steps";

const ICON: Record<UpdationLevelId, React.ReactNode> = {
  "fast-update": <Zap />,
  "deep-update": <RefreshCw />,
  "rebuild": <Layers />,
};

const SECTION_ID: Record<UpdationLevelId, string> = {
  "fast-update": "s-fast-update",
  "deep-update": "s-deep-update",
  "rebuild": "s-rebuild",
};

type Patch = (next: Partial<CrenupSettings>) => void;

/** The level's two numbers and the views they make. */
function Schedule({
  level,
  first,
  every,
  firstMin,
  firstMax,
  onFirst,
  onEvery,
  disabled,
  enabled,
  onEnabled,
}: {
  /** The level's on/off switch (MESITA-5288); none = always on. */
  enabled?: boolean;
  onEnabled?: (v: boolean) => void;
  level: UpdationLevelId;
  first: number;
  every: number;
  firstMin: number;
  firstMax: number;
  onFirst: (v: number) => void;
  onEvery: (v: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="mt-ds-lg">
      {onEnabled && (
        <div className="mb-ds-lg">
          <SwitchRow
            label="On"
            checked={enabled !== false}
            pending={disabled}
            onCheckedChange={onEnabled}
          />
        </div>
      )}
      <div className="grid gap-ds-lg sm:grid-cols-2">
        <NumberField
          label="First after N clicks"
          value={first}
          min={firstMin}
          max={firstMax}
          onChange={onFirst}
          disabled={disabled || enabled === false}
        />
        <NumberField
          label="Then every M clicks"
          value={every}
          min={0}
          max={1000}
          onChange={onEvery}
          disabled={disabled || enabled === false}
        />
      </div>
      <p className="mt-ds-md text-ds-subhead font-semibold">
        {enabled === false ? "Off" : viewsLine(level, first, every)}
      </p>
    </div>
  );
}

function LevelCard({
  level,
  children,
}: {
  level: UpdationLevel;
  children: React.ReactNode;
}) {
  return (
    <div id={SECTION_ID[level.id]} className="scroll-mt-16">
      <SectionCard
        icon={ICON[level.id]}
        title={level.title}
        right={<Chip>{level.cost.split(" · ")[0]}</Chip>}
      >
        {level.refreshes.length > 0 && (
          <Collapsible summary={`Refreshes ${level.refreshes.length} things`}>
            <div className="flex flex-wrap gap-ds-sm">
              {level.refreshes.map((r) => (
                <Chip key={r}>{r}</Chip>
              ))}
            </div>
          </Collapsible>
        )}
        {children}
      </SectionCard>
    </div>
  );
}

/** Rebuild's one number: every M views after the build. */
function EverySchedule({
  every,
  onEvery,
  disabled,
}: {
  every: number;
  onEvery: (v: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="mt-ds-lg">
      <div className="grid gap-ds-lg sm:grid-cols-2">
        <NumberField
          label="Every M clicks"
          value={every}
          min={0}
          max={1000}
          onChange={onEvery}
          disabled={disabled}
        />
      </div>
      <p className="mt-ds-md text-ds-subhead font-semibold">{viewsLine("rebuild", 0, every)}</p>
    </div>
  );
}

export function UpdationView({
  settings,
  patch,
  pending,
  blocked,
  rebuildCost,
}: {
  settings: CrenupSettings;
  patch: Patch;
  pending: boolean;
  blocked: boolean;
  rebuildCost: CostEstimate;
}) {
  const off = pending || blocked;
  const [fast, deep, rebuild] = UPDATION_LEVELS;

  return (
    <>
      <LevelCard level={fast}>
        <Schedule
          level="fast-update"
          first={settings.updateFirstAfterViews}
          every={settings.updateEveryViews}
          firstMin={0}
          firstMax={1000}
          onFirst={(v) => patch({ updateFirstAfterViews: v })}
          onEvery={(v) => patch({ updateEveryViews: v })}
          enabled={settings.updateEnabled}
          onEnabled={(v) => patch({ updateEnabled: v })}
          disabled={off}
        />
      </LevelCard>

      <LevelCard level={deep}>
        <Schedule
          level="deep-update"
          first={settings.reviewsUpdateFirstAfterViews}
          every={settings.reviewsUpdateEveryViews}
          firstMin={0}
          firstMax={1000}
          onFirst={(v) => patch({ reviewsUpdateFirstAfterViews: v })}
          onEvery={(v) => patch({ reviewsUpdateEveryViews: v })}
          enabled={settings.reviewsUpdateEnabled}
          onEnabled={(v) => patch({ reviewsUpdateEnabled: v })}
          disabled={off}
        />
      </LevelCard>

      <LevelCard level={rebuild}>
        {/* Full width, as on Create: one estimate shape on both pages. */}
        <div className="mt-ds-sm">
          <FlowEstimate caption="Settings under Create. One place." estimate={rebuildCost} />
        </div>

        <EverySchedule
          every={settings.enrichEveryViews}
          onEvery={(v) => patch({ enrichEveryViews: v })}
          disabled={off}
        />

        <p className="text-ds-muted mt-ds-lg text-ds-subhead">
          Same steps and settings as{" "}
          <a href="#s-create" className="text-ds-ink underline underline-offset-2">
            Create ›
          </a>
        </p>
      </LevelCard>
    </>
  );
}
