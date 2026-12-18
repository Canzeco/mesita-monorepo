"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Gauge,
  Sparkles,
  Users,
  Timer,
} from "lucide-react";
import Link from "next/link";
import {
  Chip,
  Notice,
  NumberField,
  SaveBar,
  SectionCard,
  SelectField,
  SwitchRow,
} from "@/components/admin-ui";
import { chipsFor } from "./crenup-steps";
import { computeEnrichTickCost } from "./cost-model";
import { PipelineSettings } from "./PipelineSettings";
import { UpdationView } from "./UpdationView";
import { DISCOVERY_SEARCH_BARS_HREF } from "@/app/(app)/filters-config/nav";
import {
  updateAtlasConfig,
  type CrenupPrompt,
  type ModelRow,
} from "./actions";
import {
  Fields,
  FlowEstimate,
  FlowPanel,
} from "./blocks";
import { SectionStrip, type CrenupView } from "./SectionStrip";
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

// THE CRENUP PAGES (MESITA-2083: two rail rows, two pages, one client).
//   Creation    Models (the Enricher's web-search preset) · Create, which runs the
//               whole pipeline and holds its step settings (MESITA-6926)
//   Updation    Fast Update · Deep Update · Rebuild (UpdationView.tsx, MESITA-3939)
// Discovery-shaped. One Save for atlas_* on both. What Create and Google
// Search may admit lives on Discovery › Search bars. The steps follow one
// ladder, 0 Seed → 1 Details → 2 Serp → 3 Links → … → 8 Vectors
// (crenup-steps.ts).


export function CrenupClient({
  view,
  initialSettings,
  settingsUpdatedAt,
  settingsLoadError,
  prompts,
  models,
}: {
  view: CrenupView;
  initialSettings: CrenupSettings;
  settingsUpdatedAt: string | null;
  settingsLoadError: string | null;
  /**
   * What each model is TOLD, straight from the backend. Read-only, and empty
   * when the GET failed — a prompt disclosure that invents its own text would
   * be worse than an absent one.
   */
  prompts: CrenupPrompt[];
  /** Every model Mesita runs, read-only (MESITA-7327); empty when the read failed. */
  models: ModelRow[];
}) {
  const [settings, setSettings] = useState(initialSettings);
  const [savedSettings, setSavedSettings] = useState(initialSettings);
  const [settingsStamp, setSettingsStamp] = useState(settingsUpdatedAt);

  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const dirty = useMemo(
    () => JSON.stringify(settings) !== JSON.stringify(savedSettings),
    [settings, savedSettings],
  );

  // A failed GET disables Save — defaults must not overwrite live (MESITA-737).
  const blocked = settingsLoadError;
  // Creation's controls lock with Save, as Updation's do: no editing defaults.
  const off = pending || !!blocked;

  const patch = (next: Partial<CrenupSettings>) => {
    // The funnel settles when a field is left and on Save, never per key: "2"
    // on the way to "25" must not cut the counts below it.
    setSettings((s) => ({ ...s, ...next }));
    setOk(false);
  };

  const save = () => {
    if (blocked) return;
    setError(null);
    startTransition(async () => {
      const next = clampFunnel(settings);
      setSettings(next);
      const changed = changedPayload(next, savedSettings);
      if (Object.keys(changed).length === 0) return;
      const r = await updateAtlasConfig(changed, settingsStamp);
      if (r.ok) {
        setSavedSettings(next);
        setSettingsStamp(r.data.updatedAt);
        setOk(true);
      } else {
        setError(r.error);
      }
    });
  };

  const discard = () => {
    setSettings(savedSettings);
    setError(null);
    setOk(false);
  };

  // Create and Rebuild run the same pipeline (MESITA-6926), so one estimate
  // serves both cards.
  const pipelineCost = useMemo(
    () => computeEnrichTickCost(settings),
    [settings],
  );

  return (
    <>
      <SectionStrip view={view} />

      {/* pb-24 keeps the last module clear of the sticky SaveBar. */}
      <div className="flex flex-col gap-6 pb-24">
        {/* The error state says why at the top, not only in the SaveBar's
            one line at the bottom: the values below are the defaults. */}
        {blocked ? (
          <Notice tone="error">
            The settings did not load, so the values below are defaults and Save
            is off. {blocked}
          </Notice>
        ) : null}
        {view === "creation" && (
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
                <p className="text-muted-foreground type-label leading-relaxed">
                  Finds a place&apos;s links and press while it is enriched. It is the one model set here; the rest are listed below.
                </p>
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
              <dl className="border-border mt-5 grid grid-cols-1 gap-x-6 gap-y-2 border-t pt-4 text-sm sm:grid-cols-[minmax(0,1fr)_auto]" data-admin-models>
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
            ) : null}
          </SectionCard>
        </div>

        <div id="s-create" className="scroll-mt-16">
          <SectionCard
            icon={<Sparkles />}
            title="Create"
            subtitle="The whole pipeline, steps 0 to 8. The place stays hidden until its build lands."
            right={<Chip>Higher cost · Google · Apify · Firecrawl · Perplexity</Chip>}
          >
            <FlowPanel
              facts={[
                {
                  term: "Starts",
                  detail: (
                    <>
                      A person adds a place.{" "}
                      <Link
                        href={DISCOVERY_SEARCH_BARS_HREF}
                        className="text-foreground underline underline-offset-2"
                      >
                        Discovery&apos;s place rules
                      </Link>{" "}
                      decide whether the add is allowed: only Mesita&apos;s place types.
                    </>
                  ),
                },
                {
                  term: "Stops",
                  detail: (
                    <>
                      Google{" "}
                      <code className="bg-muted rounded px-1 py-0.5 text-xs">
                        CLOSED_PERMANENTLY
                      </code>{" "}
                      is refused 422 before any row exists.
                    </>
                  ),
                },
              ]}
              // The step list is on this page, under Create (MESITA-6926).
              steps={chipsFor("create")}
              estimate={
                <FlowEstimate
                  caption="The whole pipeline, settings below. One place."
                  estimate={pipelineCost}
                />
              }
            />
            <div className="mt-4">
              <p className="text-muted-foreground text-sm leading-relaxed">
                Create runs the whole pipeline at once. It writes a quick
                basic profile first, keeps the place hidden while the full
                build runs (about one to two minutes), and shows it when the
                build lands. If the build fails, the basic profile goes live
                and the next view tries again.
              </p>
              <PipelineSettings
                settings={settings}
                patch={patch}
                off={off}
                prompts={prompts}
              />
              <div className="border-border mt-5 flex flex-col gap-3 border-t pt-5">
                <p className="text-muted-foreground text-sm leading-relaxed">
                  A Google result in a list is not a profile. Browsing Home or a
                  Search list never creates one; seeing a card never creates
                  one. Opening the full profile
                  does: Mesita looks the place up by its Google Place ID and
                  creates its Mesita Place if none exists. Each app has its own
                  switch.
                </p>
                <SwitchRow
                  label="Create the profile on open · consumer app"
                  hint="A guest opens a Google-only place from Home, Search, or a place link."
                  checked={settings.createOnOpenConsumer}
                  pending={off}
                  onCheckedChange={(next) => patch({ createOnOpenConsumer: next })}
                />
                <SwitchRow
                  label="Create the profile on open · admin app"
                  hint="An admin opens a Google-only row from Single Place › Find."
                  checked={settings.createOnOpenAdmin}
                  pending={off}
                  onCheckedChange={(next) => patch({ createOnOpenAdmin: next })}
                />
                {/* Paid Add (MESITA-5180): a NEW place costs the guest a
                    Stripe Checkout; opening one already on Mesita is free. */}
                <SwitchRow
                  label="Charge to add a place"
                  hint="Guests pay to add a new place. Opening a place already on Mesita stays free."
                  checked={settings.consumerCreatePaid}
                  pending={off}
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
                </Fields>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  The price to add a place is set on{" "}
                  <a href="/payments" className="underline underline-offset-2">Prices</a>.
                  Starts per hour caps how many checkouts one IP may open.
                </p>
                <Fields>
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
                <p className="text-muted-foreground text-sm leading-relaxed">
                  How many new places one guest may preview on the Add sheet in
                  24 hours (each preview is one Google call). It counts previews,
                  never adds: there is no limit on adds. 1000 while
                  testing; lower it before launch.
                </p>
                {/* The Create gate (MESITA-4681; no review minimum since
                    MESITA-6901, Pato 2026-12-14): only the category. */}
                <p className="text-muted-foreground text-sm leading-relaxed">
                  A guest can add any place whose main Google category Atlas
                  allows, whatever its Google reviews or stars. There is no
                  limit on how many places a guest adds. Anonymous visitors
                  never add a place.
                </p>
                <SwitchRow
                  label="Allow places outside Atlas's Google categories · every app"
                  hint="Off: Create refuses a place whose main Google category Atlas does not allow. On: it lands on Undefined. Rating and review floors still apply."
                  checked={settings.allowAnyGoogleCategory}
                  pending={off}
                  onCheckedChange={(next) => patch({ allowAnyGoogleCategory: next })}
                />
              </div>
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
        )}

        {view === "uprich" && (
          <UpdationView
            settings={settings}
            patch={patch}
            pending={pending}
            blocked={!!blocked}
            rebuildCost={pipelineCost}
          />
        )}
      </div>

      <SaveBar
        loadError={blocked}
        dirty={dirty}
        ok={ok}
        pending={pending}
        lastChanged={settingsStamp}
        error={error}
        onDiscard={discard}
        onSave={save}
      />
    </>
  );
}
