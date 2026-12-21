"use client";

import { INSET_CLASS } from "@/components/admin-ui/classes";
import { useState, type ReactNode } from "react";
import { ArrowRight, Image as ImageIcon } from "lucide-react";
import { Instagram } from "@/components/shared/SocialIcons";
import { Switch, TextField } from "@/components/admin-ui";
import {
  MAX_GOOGLE_COLLECT,
  MAX_INSTAGRAM_COLLECT,
  MAX_SAVE_IMAGES,
  clampFunnel,
  type CrenupSettings,
} from "./crenup-guards";

/**
 * Images knobs as two source funnels, not a 7-card grid.
 * Instagram: last X newest → rank by likes → vision the top Y.
 * Google: already ranked by Places → vision the top Y.
 * The likes-keep blob field follows Y on save (no third IG number).
 */
export function ImageFunnel({
  settings,
  pending,
  onPatch,
}: {
  settings: CrenupSettings;
  pending: boolean;
  onPatch: (next: Partial<CrenupSettings>) => void;
}) {
  const settle = () => onPatch(clampFunnel(settings));
  const visionOff = !settings.imageVisionEnabled;
  return (
    <div className="space-y-ds-md">
      <SourceRow
        icon={<Instagram className="h-4 w-4" aria-hidden />}
        name="Instagram"
      >
        <FunnelNum
          label="Last"
          suffix="newest"
          value={settings.gatherInstagramDepth}
          min={1}
          max={MAX_INSTAGRAM_COLLECT}
          disabled={pending}
          ariaLabel="Instagram last newest posts to collect"
          onChange={(v) => onPatch({ gatherInstagramDepth: v })}
          onSettle={settle}
        />
        <Step>rank by likes</Step>
        <FunnelNum
          label="Vision"
          suffix="top"
          value={settings.analyzeInstagramImages}
          min={1}
          max={settings.gatherInstagramDepth}
          disabled={pending || visionOff}
          ariaLabel="Instagram posts to describe with vision"
          onChange={(v) => onPatch({ analyzeInstagramImages: v })}
          onSettle={settle}
        />
      </SourceRow>

      <SourceRow
        icon={<ImageIcon className="h-4 w-4" aria-hidden />}
        name="Google"
      >
        <FunnelNum
          label="Take"
          suffix="ranked"
          value={settings.gatherGoogleImages}
          min={1}
          max={MAX_GOOGLE_COLLECT}
          disabled={pending}
          ariaLabel="Google photos to collect"
          onChange={(v) => onPatch({ gatherGoogleImages: v })}
          onSettle={settle}
        />
        <Step>already ranked</Step>
        <FunnelNum
          label="Vision"
          suffix="top"
          value={settings.analyzeGoogleImages}
          min={1}
          max={settings.gatherGoogleImages}
          disabled={pending || visionOff}
          ariaLabel="Google photos to describe with vision"
          onChange={(v) => onPatch({ analyzeGoogleImages: v })}
          onSettle={settle}
        />
      </SourceRow>

      <div className={`${INSET_CLASS} flex flex-wrap items-center gap-x-ds-lg gap-y-ds-md`}>
        <FunnelNum
          label="Keep"
          suffix="on profile"
          value={settings.saveTotalImages}
          min={1}
          max={Math.min(
            MAX_SAVE_IMAGES,
            settings.analyzeGoogleImages + settings.analyzeInstagramImages,
          )}
          disabled={pending}
          ariaLabel="Photos kept on the profile"
          onChange={(v) => onPatch({ saveTotalImages: v })}
          onSettle={settle}
        />
        <label className="ml-auto flex items-center gap-ds-sm">
          <span className="text-ds-subhead font-semibold">Vision</span>
          <Switch
            checked={settings.imageVisionEnabled}
            pending={pending}
            label="Toggle image vision"
            onCheckedChange={(next) => onPatch({ imageVisionEnabled: next })}
          />
        </label>
      </div>
    </div>
  );
}

function SourceRow({
  icon,
  name,
  children,
}: {
  icon: ReactNode;
  name: string;
  children: ReactNode;
}) {
  return (
    <div className={INSET_CLASS}>
      <p className="flex items-center gap-ds-sm text-ds-subhead font-semibold">
        <span className="text-ds-muted">{icon}</span>
        {name}
      </p>
      <div className="mt-ds-md flex flex-wrap items-end gap-ds-sm">{children}</div>
    </div>
  );
}

function Step({ children }: { children: ReactNode }) {
  return (
    <span className="text-ds-muted mb-ds-sm inline-flex items-center gap-ds-xs px-ds-xs text-ds-caption-1">
      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      {children}
    </span>
  );
}

function FunnelNum({
  label,
  suffix,
  value,
  min,
  max,
  disabled,
  ariaLabel,
  onChange,
  onSettle,
}: {
  label: string;
  suffix: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  ariaLabel: string;
  onChange: (v: number) => void;
  /** The field was left: the chain below it may follow. */
  onSettle: () => void;
}) {
  // What is typed, until the field is left: an empty field is not 1.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex flex-col gap-ds-xs">
      <span className="text-ds-muted text-ds-eyebrow uppercase font-semibold">
        {label}
      </span>
      <span className="flex items-center gap-ds-sm">
        <TextField
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={draft ?? String(value)}
          disabled={disabled}
          aria-label={ariaLabel}
          onChange={(v) => {
            setDraft(v);
            const raw = Number(v);
            if (v.trim() === "" || Number.isNaN(raw)) return;
            onChange(Math.max(min, Math.min(max, Math.round(raw))));
          }}
          onBlur={() => {
            if (draft === null) return;
            setDraft(null);
            onSettle();
          }}
          className="w-20"
        />
        <span className="text-ds-muted text-ds-caption-1">{suffix}</span>
      </span>
    </label>
  );
}
