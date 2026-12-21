// Brand › Rules, Logo misuse, Voice.

import { Chip } from "@/components/admin-ui";
import { MesitaLogo } from "@/components/brand/MesitaLogo";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { MesitaWordmark } from "@/components/brand/MesitaWordmark";
import { BRAND_GEOMETRY } from "@/components/brand/brand-data";
import glossary from "../../../../../../assets/i18n/glossary.json";
import { Misuse, Section } from "./brand-parts";
import { PRODUCT_NOUNS, VOICE } from "./brand-values";

export function RulesSection() {
  return (
    <Section
      title="Rules"
      hint={`Clear space: keep ${BRAND_GEOMETRY.clearSpace}× the mark's width free on every side. Minimum sizes: horizontal ${BRAND_GEOMETRY.minSize.horizontalPx}px wide, stacked ${BRAND_GEOMETRY.minSize.stackedPx}px, bare mark ${BRAND_GEOMETRY.minSize.markPx}px.`}
    >
      <ul className="text-ds-muted grid grid-cols-1 gap-ds-sm text-ds-footnote leading-relaxed sm:grid-cols-2">
        {[
          "Don't rebuild the wordmark as live text — it's outlines so it can't reflow when Fraunces fails to load.",
          "Don't colour the mark and wordmark differently from each other.",
          "Don't put the pink logo on a pink surface — use the white one.",
          "Don't rotate, skew, shadow, outline, or squash it.",
          "Don't set the flame in a circle — the badge is a rounded square; a circle crops the wisps.",
          "Don't use an emoji as the logo. 🦚 and 🌲 shipped as the brand mark across four apps until this system replaced them.",
        ].map((rule) => (
          <li
            key={rule}
            className="border-ds-separator rounded-ds-lg border px-ds-md py-ds-md"
          >
            {rule}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function LogoMisuseSection() {
  return (
    <Section
      title="Logo misuse"
      hint="The rules above, drawn with the shipped components so the mistake is recognisable on sight."
    >
      <div className="grid grid-cols-1 gap-ds-lg sm:grid-cols-3">
        <Misuse rule="Rotate or skew it.">
          <MesitaLogo variant="horizontal" className="text-ds-tint h-9 w-auto -rotate-12" />
        </Misuse>
        <Misuse rule="Squash or stretch it.">
          <MesitaLogo variant="horizontal" className="text-ds-tint h-9 w-auto scale-y-50" />
        </Misuse>
        <Misuse rule="Put the pink logo on a pink surface: use the white one." pink>
          <MesitaLogo variant="horizontal" className="text-ds-tint h-9 w-auto" />
        </Misuse>
        <Misuse rule="Colour the mark and the wordmark differently.">
          <span className="flex items-end gap-ds-sm">
            <MesitaMark className="text-ds-tint h-9 w-9" />
            <MesitaWordmark className="text-ds-ink h-6 w-auto" />
          </span>
        </Misuse>
        <Misuse rule="Set the flame in a circle: the badge is a rounded square, and a circle crops the wisps.">
          <span className="bg-pink-gradient flex h-16 w-16 items-center justify-center overflow-hidden rounded-ds-full">
            <MesitaMark className="h-full w-full text-ds-on-dark" />
          </span>
        </Misuse>
        <Misuse rule="Rebuild the wordmark as live text: it is outlines, so it cannot reflow.">
          <span className="font-display text-primary text-3xl font-semibold">mesita.</span>
        </Misuse>
      </div>
    </Section>
  );
}

export function VoiceSection() {
  return (
    <Section
      title="Voice"
      hint="How Mesita writes. These are the rules an agent copies into every screen, notification and email."
    >
      <ul className="grid grid-cols-1 gap-ds-sm">
        {VOICE.map((v) => (
          <li key={v.rule} className="border-ds-separator rounded-ds-lg border px-ds-md py-ds-md text-ds-footnote leading-relaxed">
            <span className="font-semibold">{v.rule}</span>{" "}
            <span className="text-ds-muted">{v.detail}</span>
          </li>
        ))}
      </ul>

      <div className="mt-ds-lg grid grid-cols-1 gap-ds-lg sm:grid-cols-2">
        <div className="border-ds-separator rounded-ds-lg border p-ds-lg">
          <p className="text-ds-footnote font-semibold">Words that stay in English</p>
          <div className="mt-ds-sm flex flex-wrap gap-ds-sm">
            {glossary.terms.map((t) => (
              <Chip key={t}>{t}</Chip>
            ))}
          </div>
          <p className="text-ds-muted mt-ds-sm font-mono text-ds-caption-2">
            assets/i18n/glossary.json · and every ticket status
          </p>
        </div>
        <div className="border-ds-separator rounded-ds-lg border p-ds-lg">
          <p className="text-ds-footnote font-semibold">The product nouns</p>
          <div className="mt-ds-sm flex flex-wrap gap-ds-sm">
            {PRODUCT_NOUNS.map((n) => (
              <Chip key={n}>{n}</Chip>
            ))}
          </div>
          <p className="text-ds-muted mt-ds-sm font-mono text-ds-caption-2">assets/i18n/glossary.json · docs/vocabulary</p>
        </div>
      </div>
    </Section>
  );
}
