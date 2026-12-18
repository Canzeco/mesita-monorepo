"use client";

import { useMemo, useState } from "react";
import {
  Gauge,
  Sparkles,
  Users,
  Timer,
} from "lucide-react";
import Link from "next/link";
import {
  Chip,
  NumberField,
  SectionCard,
  SelectField,
  SwitchRow,
  Collapsible,
} from "@/components/admin-ui";
import { computeEnrichTickCost, type CostEstimate } from "./cost-model";
import { PipelineSettings } from "./PipelineSettings";
import { DISCOVERY_SEARCH_BARS_HREF } from "@/app/(app)/filters-config/nav";
import {
  updateEnrichConfig,
  type CrenupPrompt,
  type ModelRow,
} from "./actions";
import {
  Fields,
  FlowEstimate,
} from "./blocks";
import {
  CREATE_STARTS_PER_IP_HOUR_MAX,
  CREATE_STARTS_PER_IP_HOUR_MIN,
  ENRICHER_PERPLEXITY_PRESETS,
  changedPayload,
  clampFunnel,
  type CrenupSettings,
} from "./crenup-guards";

/** Multiple Places on its Google search — where Create actually runs. */
const CREATE_BOX_HREF = "/manage-multiple?find=google";

// CREATION AND UPDATION, on Settings › Places (MESITA-7366: one page).
//   Creation    Models (the Enricher's web-search preset) · Create, which runs the
//               whole pipeline and holds its step settings (MESITA-6926)
//   Updation    Fast Update · Deep Update · Rebuild (UpdationView.tsx, MESITA-3939)
// One editor for both (`useCrenupEditor`), saved by the page's one Save. What
// Create and Google Search may admit lives on Discovery › Search bars. The
// steps follow one ladder, 0 Seed → 1 Details → 2 Serp → 3 Links → … → 8
// Vectors (crenup-steps.ts).

/** What a section's save answers the page: the row's new stamp, or a refusal
 *  the section already shows. */
export type SectionSaved = { ok: true; updatedAt: string | null } | { ok: false };

export function useCrenupEditor(initialSettings: CrenupSettings, loadError: string | null) {
  const [settings, setSettings] = useState(initialSettings);
  const [savedSettings, setSavedSettings] = useState(initialSettings);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  // A failed GET disables Save: defaults must not overwrite live (MESITA-737).
  const dirty = useMemo(
    () => !loadError && JSON.stringify(settings) !== JSON.stringify(savedSettings),
    [settings, savedSettings, loadError],
  );

  const patch = (next: Partial<CrenupSettings>) => {
    // The funnel settles when a field is left and on Save, never per key: "2"
    // on the way to "25" must not cut the counts below it.
    setSettings((s) => ({ ...s, ...next }));
    setOk(false);
  };

  /** `stamp` is the row's `updatedAt` as the page last knew it. */
  const save = async (stamp: string | null): Promise<SectionSaved> => {
    if (loadError) return { ok: false };
    setError(null);
    const next = clampFunnel(settings);
    setSettings(next);
    const changed = changedPayload(next, savedSettings);
    if (Object.keys(changed).length === 0) return { ok: true, updatedAt: stamp };
    setPending(true);
    const r = await updateEnrichConfig(changed, stamp).catch((e) => ({
      ok: false as const,
      error: e instanceof Error ? e.message : String(e),
    }));
    setPending(false);
    if (!r.ok) {
      setError(r.error);
      return { ok: false };
    }
    setSavedSettings(next);
    setOk(true);
    return { ok: true, updatedAt: r.data.updatedAt };
  };

  const discard = () => {
    setSettings(savedSettings);
    setError(null);
    setOk(false);
  };

  // Create and Rebuild run the same pipeline (MESITA-6926), so one estimate
  // serves both cards.
  const pipelineCost = useMemo(() => computeEnrichTickCost(settings), [settings]);

  return { settings, patch, save, discard, dirty, pending, error, ok, blocked: loadError, pipelineCost };
}

export function CreationCards({
  settings,
  patch,
  off,
  prompts,
  models,
  pipelineCost,
}: {
  settings: CrenupSettings;
  patch: (next: Partial<CrenupSettings>) => void;
  /** Saving, or the settings did not load: no editing defaults. */
  off: boolean;
  /**
   * What each model is TOLD, straight from the backend. Read-only, and empty
   * when the GET failed: a prompt disclosure that invents its own text would
   * be worse than an absent one.
   */
  prompts: CrenupPrompt[];
  /** Every model Mesita runs, read-only (MESITA-7327); empty when the read failed. */
  models: ModelRow[];
  pipelineCost: CostEstimate;
}) {
  return (
    <>
        <div id="s-models" className="scroll-mt-16">
          <SectionCard
            icon={<Gauge />}
            title="Models"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
              <div className="min-w-0">
                <label htmlFor="enricher-web-search" className="text-sm font-medium">
                  Enricher web search
                </label>
              </div>
              <div className="w-full min-w-0 sm:w-80">
                <SelectField
                  id="enricher-web-search"
                  value={settings.perplexityPreset}
                  disabled={off}
                  onChange={(v) => patch({ perplexityPreset: v as CrenupSettings["perplexityPreset"] })}
                >
                  {ENRICHER_PERPLEXITY_PRESETS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </SelectField>
              </div>
            </div>
            {models.length > 0 ? (
              <Collapsible summary={`Fixed models · ${models.length}`}>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto]" data-admin-models>
                {models.map((m) => (
                  <div key={m.job} className="contents">
                    <dt className="text-muted-foreground">{m.job}</dt>
                    <dd className="min-w-0 font-mono [overflow-wrap:anywhere] sm:text-right">
                      {m.model}
                      <span className="text-muted-foreground ml-2 font-sans">{m.set === "stored" ? "by migration" : "in code"}</span>
                    </dd>
                  </div>
                ))}
              </dl>
              </Collapsible>
            ) : null}
          </SectionCard>
        </div>

        <div id="s-create" className="scroll-mt-16">
          <SectionCard
            icon={<Sparkles />}
            title="Create"
            right={<Chip>Higher cost</Chip>}
          >
            <div className="mt-2">
              <FlowEstimate caption="The whole pipeline, one place." estimate={pipelineCost} />
              <PipelineSettings
                settings={settings}
                patch={patch}
                off={off}
                prompts={prompts}
              />
              <div className="border-border mt-5 flex flex-col gap-3 border-t pt-5">
                <SwitchRow
                  label="Create the profile on open · consumer app"
                  hint="A guest opens a Google-only place from Home, Search, or a place link."
                  checked={settings.createOnOpenConsumer}
                  pending={off}
                  quiet
                  onCheckedChange={(next) => patch({ createOnOpenConsumer: next })}
                />
                <SwitchRow
                  label="Create the profile on open · admin app"
                  hint="An admin opens a Google-only row from Single Place › Find."
                  checked={settings.createOnOpenAdmin}
                  pending={off}
                  quiet
                  onCheckedChange={(next) => patch({ createOnOpenAdmin: next })}
                />
                {/* Paid Add (MESITA-5180): a NEW place costs the guest a
                    Stripe Checkout; opening one already on Mesita is free. */}
                <SwitchRow
                  label="Charge to add a place"
                  hint="Guests pay to add a new place. Opening a place already on Mesita stays free."
                  checked={settings.consumerCreatePaid}
                  pending={off}
                  quiet
                  onCheckedChange={(next) => patch({ consumerCreatePaid: next })}
                />
                <Fields>
                  <NumberField
                    icon={<Timer className="text-muted-foreground h-4 w-4" />}
                    label="Starts per hour per IP"
                    value={settings.consumerCreateStartsPerIpHour}
                    min={CREATE_STARTS_PER_IP_HOUR_MIN}
                    max={CREATE_STARTS_PER_IP_HOUR_MAX}
                    onChange={(v) => patch({ consumerCreateStartsPerIpHour: v })}
                    disabled={off}
                  />
                  <NumberField
                    icon={<Users className="text-muted-foreground h-4 w-4" />}
                    label="Guest previews per day"
                    value={settings.consumerCreatesPerDay}
                    min={1}
                    max={10000}
                    onChange={(v) => patch({ consumerCreatesPerDay: v })}
                    disabled={off}
                  />
                </Fields>
                <SwitchRow
                  label="Allow any Google category"
                  hint="Off: Create refuses a place whose main Google category is not allowed. On: it lands on Undefined. Rating and review floors still apply."
                  checked={settings.allowAnyGoogleCategory}
                  pending={off}
                  quiet
                  onCheckedChange={(next) => patch({ allowAnyGoogleCategory: next })}
                />
              </div>
              <Collapsible summary="How adding a place works">
                <div className="text-muted-foreground flex max-w-3xl flex-col gap-2 text-sm leading-relaxed">
                  <p>
                      A person adds a place.{" "}
                      <Link
                        href={DISCOVERY_SEARCH_BARS_HREF}
                        className="text-foreground underline underline-offset-2"
                      >
                        Discovery&apos;s place rules
                      </Link>{" "}
                      decide whether the add is allowed: only Mesita&apos;s place types.
                  </p>
                  <p>
                    Create writes a quick basic profile first, keeps the place hidden while the full build runs (about
                    one to two minutes), and shows it when the build lands. If the build fails, the basic profile goes
                    live and the next view tries again. A place Google marks permanently closed is refused.
                  </p>
                  <p>
                    Browsing a list never creates a profile; opening the full profile does, when that app&apos;s switch
                    is on. Anonymous visitors never add a place.
                  </p>
                  <p>
                    The price to add a place is set on{" "}
                    <a href="/payments" className="text-foreground underline underline-offset-2">Prices</a>. Starts per
                    hour caps how many checkouts one IP may open. Guest previews per day counts previews on the Add
                    sheet (one Google call each), never adds; lower it before launch.
                  </p>
                </div>
              </Collapsible>
              {/* This page CONFIGURES Create; it does not run it. The door is
                  Multiple Places › Create, same idiom as the Models section's jump. */}
              <p className="text-muted-foreground mt-3 text-sm">
                <Link
                  href={CREATE_BOX_HREF}
                  className="text-foreground font-semibold underline underline-offset-2"
                >
                  Create a place ›
                </Link>
              </p>
            </div>
          </SectionCard>
        </div>

    </>
  );
}
