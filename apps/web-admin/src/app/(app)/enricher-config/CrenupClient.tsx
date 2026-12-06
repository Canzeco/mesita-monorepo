"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Gauge,
  Sparkles,
  Users,
  Star,
  CalendarDays,
  DollarSign,
  Timer,
} from "lucide-react";
import Link from "next/link";
import {
  Chip,
  Notice,
  NumberField,
  SaveBar,
  SectionCard,
  SwitchRow,
} from "@/components/admin-ui";
import { KnobState } from "@/components/admin-ui/config";
import { chipsFor } from "./crenup-steps";
import {
  computeCreateCost,
  computeEnrichTickCost,
} from "./cost-model";
import { UpdationView } from "./UpdationView";
import { DISCOVERY_SEARCH_BARS_HREF } from "@/app/(app)/filters-config/nav";
import {
  updateAtlasConfig,
  type CrenupPrompt,
} from "./actions";
import {
  Fields,
  FlowEstimate,
  FlowPanel,
} from "./blocks";
import { SectionStrip, type CrenupView } from "./SectionStrip";
import {
  CREATE_PRICE_CENTS_MAX,
  CREATE_PRICE_CENTS_MIN,
  CREATE_STARTS_PER_IP_HOUR_MAX,
  CREATE_STARTS_PER_IP_HOUR_MIN,
  changedPayload,
  clampFunnel,
  priceCentsFromDollars,
  type CrenupSettings,
} from "./crenup-guards";
import { MODELS_PARENT } from "../models-config/nav";
import { UPRICH_PARENT } from "./nav";

/** The Create box on Multiple Places — where Create actually runs. */
const CREATE_BOX_HREF = "/manage-multiple#create";

// THE CRENUP PAGES (MESITA-2083: two rail rows, two pages, one client).
//   Creation    Models (a link to /models-config) · Create
//   Updation    Fast Update · Deep Update · Deep Enrich (UpdationView.tsx, MESITA-3939)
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

  const createCost = useMemo(() => computeCreateCost(settings), [settings]);
  const enrichCost = useMemo(
    () => computeEnrichTickCost(settings),
    [settings],
  );

  return (
    <>
      <SectionStrip view={view} />

      {/* pb-24 keeps the last module clear of the sticky SaveBar. */}
      <div className="flex flex-col gap-4 pb-24">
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
            <p className="text-muted-foreground mt-4 text-sm">
              Which AI model each step uses is set on{" "}
              <Link
                href={MODELS_PARENT.href}
                className="text-foreground font-semibold underline underline-offset-2"
              >
                Models ›
              </Link>
            </p>
          </SectionCard>
        </div>

        <div id="s-create" className="scroll-mt-16">
          <SectionCard
            icon={<Sparkles />}
            title="Create"
            subtitle="One function. It awaits steps 0, 1, 7 and 8."
            right={<Chip>Low cost · three Google calls and one prompt</Chip>}
          >
            <FlowPanel
              facts={[
                {
                  term: "Starts",
                  detail: (
                    <>
                      A person or Memo adds a place.{" "}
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
              // Functions lives on Updation, so Create's chips cross over.
              steps={chipsFor("create", UPRICH_PARENT.href).map((c) =>
                // Seed is Create's own step (MESITA-3939): it stays here.
                c.number === 0 ? { ...c, href: "#s-create" } : c,
              )}
              estimate={
                <FlowEstimate
                  caption="Details + Description + Vectors. One place."
                  estimate={createCost}
                />
              }
            />
            <div className="mt-4">
              <p className="text-muted-foreground text-sm leading-relaxed">
                Create mints the ugly profile without queuing the Enricher.
                Updation&apos;s Deep Enrich (first after N views) decides
                when it runs by itself.
              </p>
              <div className="mt-4 flex flex-col gap-3">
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
                    icon={<DollarSign className="text-muted-foreground h-4 w-4" />}
                    label="Price to add a place · US$"
                    value={settings.consumerCreatePriceCents / 100}
                    min={CREATE_PRICE_CENTS_MIN / 100}
                    max={CREATE_PRICE_CENTS_MAX / 100}
                    decimals
                    onChange={(v) =>
                      patch({ consumerCreatePriceCents: priceCentsFromDollars(v) })
                    }
                    disabled={off}
                  />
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
                  The price is what a guest pays at checkout, in US dollars.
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
                  24 hours (each preview is one Google call). How many places an
                  account may add in a day is Security › Limits. 1000 while
                  testing; lower it before launch.
                </p>
                {/* The Create gates (Pato, 2026-11-22, MESITA-4681). A guest
                    still sees any place's preview; Generate follows these. */}
                <Fields>
                  <NumberField
                    icon={<Star className="text-muted-foreground h-4 w-4" />}
                    label="Minimum Google reviews · guests"
                    value={settings.consumerMinGoogleReviews}
                    min={0}
                    max={100000}
                    onChange={(v) => patch({ consumerMinGoogleReviews: v })}
                    disabled={off}
                  />
                  <NumberField
                    icon={<CalendarDays className="text-muted-foreground h-4 w-4" />}
                    label="Places a guest may add per month"
                    value={settings.consumerCreatesPerMonth}
                    min={1}
                    max={10000}
                    onChange={(v) => patch({ consumerCreatesPerMonth: v })}
                    disabled={off}
                  />
                </Fields>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  Consumer app only. A guest can search any place and see its
                  preview, but Generate is off below the minimum reviews, and
                  after their places for the month (counted from the 1st,
                  Mexico City time). The preview tells them how many are left.
                  Anonymous visitors never add a place.
                </p>
                {settings.consumerCreatePaid && (
                  <KnobState
                    kind="fallback"
                    reason="Charge to add a place is on: the monthly limit applies only while charging is off."
                  />
                )}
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
            prompts={prompts}
            enrichCost={enrichCost}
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
