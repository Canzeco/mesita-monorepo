"use client";

// THE PIPELINE'S STEPS AND SETTINGS (MESITA-6926). Create runs the whole
// ladder, 0 Seed → 8 Vectors, so the settings those steps read live under
// Create on Creation. Rebuild runs steps 1–8 again with these same settings;
// its card on Updation links here instead of repeating them. Each step row is
// a link target (id f-<key>) for the step chips on both pages. Links inside
// the page are plain <a>: a same-route next/link updates the hash without a
// hashchange, and the settings groups open on hashchange.

import { Facebook, Instagram } from "@/components/shared/SocialIcons";
import { Globe, ShoppingBag, Star } from "lucide-react";
import {
  Collapsible,
  FOCUS_RING_CLASS,
  NumberField,
  TextAreaField,
} from "@/components/admin-ui";
import { cn } from "@/components/admin-ui/cn";
import type { CrenupPrompt } from "./actions";
import { Fields, KnobElsewhere, PromptDisclosure } from "./blocks";
import type { CrenupSettings } from "./crenup-guards";
import { CRENUP_STEP_SPECS, STEP_SETTINGS } from "./crenup-steps";
import { ImageFunnel } from "./ImageFunnel";

const MAX_DISCOVERY_CANDIDATES = 10;

type Patch = (next: Partial<CrenupSettings>) => void;

function Label({ children }: { children: React.ReactNode }) {
  return (
    // The group label role (docs/design/design-map-web-admin.md type role 3).
    <p className="text-muted-foreground type-eyebrow mb-2">{children}</p>
  );
}

/** The ladder's steps 0–8. Each row is a link target for the step chips. */
function Steps() {
  const steps = CRENUP_STEP_SPECS.filter((s) => s.flows.includes("create"));
  return (
    <div className="mt-5">
      <Label>Steps</Label>
      <ol className="border-border divide-border divide-y overflow-hidden rounded-xl border">
        {steps.map((s) => {
          const settings = STEP_SETTINGS[s.key];
          return (
            <li
              key={s.key}
              id={s.id}
              className="flex scroll-mt-16 items-center justify-between gap-3 px-4 py-3 text-sm"
            >
              <span className="min-w-0">
                <span className="text-muted-foreground mr-2 font-mono tabular-nums">{s.number}</span>
                {s.name}
              </span>
              {settings && (
                <a
                  href={settings.href}
                  className={cn(
                    "text-muted-foreground hover:text-foreground shrink-0 rounded-full text-right text-sm underline-offset-2 hover:underline",
                    FOCUS_RING_CLASS,
                  )}
                >
                  {settings.label} ›
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function PipelineSettings({
  settings,
  patch,
  off,
  prompts,
}: {
  settings: CrenupSettings;
  patch: Patch;
  off: boolean;
  prompts: CrenupPrompt[];
}) {
  const promptFor = (key: string) => prompts.find((p) => p.key === key);

  return (
    <div className="border-border mt-5 border-t pt-1">
      <Steps />

      <div className="border-border mt-5 border-t pt-1">
        <Collapsible id="k-links" summary="Links" defaultOpen>
          <Fields>
            <NumberField
              icon={<Globe className="text-muted-foreground h-4 w-4" />}
              label="Website candidates"
              value={settings.discoverWebsiteN}
              min={0}
              max={MAX_DISCOVERY_CANDIDATES}
              onChange={(v) => patch({ discoverWebsiteN: v })}
              disabled={off}
            />
            <NumberField
              icon={<Instagram className="text-muted-foreground h-4 w-4" />}
              label="Instagram candidates"
              value={settings.discoverInstagramN}
              min={0}
              max={MAX_DISCOVERY_CANDIDATES}
              onChange={(v) => patch({ discoverInstagramN: v })}
              disabled={off}
            />
            <NumberField
              icon={<Facebook className="text-muted-foreground h-4 w-4" />}
              label="Facebook candidates"
              value={settings.discoverFacebookN}
              min={0}
              max={MAX_DISCOVERY_CANDIDATES}
              onChange={(v) => patch({ discoverFacebookN: v })}
              disabled={off}
            />
            <NumberField
              icon={<Star className="text-muted-foreground h-4 w-4" />}
              label="OpenTable candidates"
              value={settings.discoverOpentableN}
              min={0}
              max={MAX_DISCOVERY_CANDIDATES}
              onChange={(v) => patch({ discoverOpentableN: v })}
              disabled={off}
            />
            <NumberField
              icon={<ShoppingBag className="text-muted-foreground h-4 w-4" />}
              label="Uber Eats candidates"
              value={settings.discoverUbereatsN}
              min={0}
              max={MAX_DISCOVERY_CANDIDATES}
              onChange={(v) => patch({ discoverUbereatsN: v })}
              disabled={off}
            />
          </Fields>
          <PromptDisclosure prompt={promptFor("resolver")} preset={settings.perplexityPreset} />
        </Collapsible>

        <p id="k-reviews" className="text-muted-foreground mt-5 scroll-mt-16 text-sm">
          <span className="font-medium">Reviews</span> · the 100 newest Google reviews, fixed.
        </p>

        <Collapsible id="k-images" summary="Images" defaultOpen>
          <ImageFunnel settings={settings} pending={off} onPatch={patch} />
          <Collapsible summary="Analysis and sorting prompts">
            <div className="grid gap-4 lg:grid-cols-2">
              <TextAreaField
                well
                maxLength={4000}
                label="Analysis prompt"
                value={settings.imageAnalysisPrompt}
                onChange={(v) => patch({ imageAnalysisPrompt: v })}
                disabled={off}
              />
              <TextAreaField
                well
                maxLength={4000}
                label="Sorting prompt"
                value={settings.imageSortingPrompt}
                onChange={(v) => patch({ imageSortingPrompt: v })}
                disabled={off}
              />
            </div>
          </Collapsible>
        </Collapsible>

        <Collapsible id="k-models" summary="Models and prompts">
          <div className="space-y-2">
            <KnobElsewhere>
              Research uses the <b>Search model</b> and descriptions the <b>Text model</b>, both
              set in Models. Vectors are locked to <b>text-embedding-3-small</b>.
            </KnobElsewhere>
          </div>
          <PromptDisclosure prompt={promptFor("scout")} preset={settings.perplexityPreset} />
          <PromptDisclosure prompt={promptFor("presentation")} />
        </Collapsible>
      </div>
    </div>
  );
}
