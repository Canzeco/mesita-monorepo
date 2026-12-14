"use client";

// UPDATION (MESITA-3939): three cards, one anatomy, cheapest first. Each box
// holds its controls; the explanations live in UPDATION_FAQS (MESITA-5324).
//   Fast Update · Deep Update · Rebuild
// Each card says who it runs on, what it costs, what it refreshes and when it
// runs. Rebuild (MESITA-6926, was Deep Enrich) runs the build again with the
// settings that live under Create on Creation: its step chips link there
// rather than repeat them. It has one number, every M views; Create already
// ran the whole pipeline, so there is no "first after".

import { Layers, RefreshCw, Zap } from "lucide-react";
import {
  Chip,
  NumberField,
  SectionCard,
  SwitchRow,
} from "@/components/admin-ui";
import { FlowEstimate, StepChips } from "./blocks";
import type { CostEstimate } from "./cost-model";
import type { CrenupSettings } from "./crenup-guards";
import {
  chipsFor,
  UPDATION_LEVELS,
  viewsLine,
  type UpdationLevel,
  type UpdationLevelId,
} from "./crenup-steps";
import { CREATION_PARENT } from "./nav";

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

function Label({ children }: { children: React.ReactNode }) {
  return (
    // The group label role (docs/design/design-map-web-admin.md type role 3).
    <p className="text-muted-foreground type-eyebrow mb-2">
      {children}
    </p>
  );
}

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
    <div className="border-border mt-5 border-t pt-5">
      <Label>When it runs</Label>
      {onEnabled && (
        <div className="mb-4">
          <SwitchRow
            label="On"
            checked={enabled !== false}
            pending={disabled}
            onCheckedChange={onEnabled}
          />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="First after N views"
          value={first}
          min={firstMin}
          max={firstMax}
          onChange={onFirst}
          disabled={disabled || enabled === false}
        />
        <NumberField
          label="Then every M views"
          value={every}
          min={0}
          max={1000}
          onChange={onEvery}
          disabled={disabled || enabled === false}
        />
      </div>
      <p className="mt-3 text-sm font-medium">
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
        subtitle={level.purpose}
        right={
          <>
            <Chip>{level.runsOn}</Chip>
            <Chip>{level.cost}</Chip>
          </>
        }
      >
        {level.refreshes.length > 0 && (
          <div className="mt-5">
            <Label>Refreshes</Label>
            <div className="flex flex-wrap gap-1.5">
              {level.refreshes.map((r) => (
                <Chip key={r}>{r}</Chip>
              ))}
            </div>
          </div>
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
    <div className="border-border mt-5 border-t pt-5">
      <Label>When it runs</Label>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="Every M views"
          value={every}
          min={0}
          max={1000}
          onChange={onEvery}
          disabled={disabled}
        />
      </div>
      <p className="mt-3 text-sm font-medium">{viewsLine("rebuild", 0, every)}</p>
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
        <div className="mt-5">
          <FlowEstimate caption="Settings on Creation. One place." estimate={rebuildCost} />
        </div>

        <EverySchedule
          every={settings.enrichEveryViews}
          onEvery={(v) => patch({ enrichEveryViews: v })}
          disabled={off}
        />

        <div className="border-border mt-5 border-t pt-5">
          <Label>Steps</Label>
          <StepChips steps={chipsFor("enrich", CREATION_PARENT.href)} />
          <p className="text-muted-foreground mt-3 text-sm">
            The same steps as Create, with the same settings. Change them on{" "}
            <a href={CREATION_PARENT.href} className="text-foreground underline underline-offset-2">
              Creation ›
            </a>
          </p>
        </div>
      </LevelCard>
    </>
  );
}
