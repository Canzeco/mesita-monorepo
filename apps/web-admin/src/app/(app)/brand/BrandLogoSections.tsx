// Brand › Lockups, Mark and wordmark, Beta tag.

import { MesitaLogo } from "@/components/brand/MesitaLogo";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { MesitaWordmark } from "@/components/brand/MesitaWordmark";
import { BRAND_BETA_TAG, BRAND_GEOMETRY } from "@/components/brand/brand-data";
import { Card, Section, WrittenWordmarkWithTag } from "./brand-parts";
import { SMALL_STEP, WORDMARK_STEP } from "./brand-values";

export function LockupsSection() {
  return (
    <Section
      title="Lockups"
      hint="Horizontal is the default — headers, nav, email. Stacked is for splash, auth panes, share cards, and print. Size by height; colour by text colour."
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card label='<MesitaLogo variant="horizontal" />'>
          <MesitaLogo
            variant="horizontal"
            className="text-primary h-9 w-auto"
          />
        </Card>
        <Card label='variant="horizontal" · on --gradient-brand' dark>
          <MesitaLogo
            variant="horizontal"
            className="h-9 w-auto text-white"
          />
        </Card>
        <Card label='<MesitaLogo variant="stacked" />'>
          <MesitaLogo variant="stacked" className="text-primary h-24 w-auto" />
        </Card>
        <Card label='variant="stacked" · on --gradient-brand' dark>
          <MesitaLogo variant="stacked" className="h-24 w-auto text-white" />
        </Card>
      </div>
    </Section>
  );
}

export function MarkAndWordmarkSection() {
  return (
    <Section
      title="Mark and wordmark"
      hint={`The flame alone carries the brand wherever the name is already on screen. Its area centroid sits at ${Math.round(
        BRAND_GEOMETRY.markOpticalCenterPct * 1000,
      ) / 10}% of its height — bottom-heavy — which is what the horizontal lockup aligns to, not the middle of its box.`}
    >
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Card label="<MesitaMark /> 64px">
          <MesitaMark className="text-primary h-16 w-16" />
        </Card>
        <Card label="24px · 16px (min)">
          <div className="flex items-end gap-3">
            <MesitaMark className="text-primary h-6 w-6" />
            <MesitaMark className="text-primary h-4 w-4" />
          </div>
        </Card>
        <Card label="mark-badge.svg · iOS, OG">
          <span className="bg-pink-gradient flex h-16 w-16 items-center justify-center rounded-[22%]">
            <MesitaMark className="h-[62%] w-[62%] text-white" />
          </span>
        </Card>
        <Card label="<MesitaWordmark />">
          <MesitaWordmark className="text-primary h-6 w-auto" />
        </Card>
      </div>
    </Section>
  );
}

export function BetaTagSection() {
  return (
    <Section title="Beta tag" hint={BRAND_BETA_TAG.use}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card label={`<MesitaBetaTag /> · ${WORDMARK_STEP.token}`}>
          <span className="text-primary">
            <WrittenWordmarkWithTag sizeToken={WORDMARK_STEP.token} />
          </span>
        </Card>
        <Card label="on --gradient-brand · the wordmark's colour" dark>
          <span className="text-white">
            <WrittenWordmarkWithTag sizeToken={WORDMARK_STEP.token} />
          </span>
        </Card>
        <Card label={`${SMALL_STEP.token} · the tag holds at ${BRAND_BETA_TAG.floorPx}px`}>
          <span className="text-foreground">
            <WrittenWordmarkWithTag sizeToken={SMALL_STEP.token} />
          </span>
        </Card>
      </div>
      <ul className="text-muted-foreground mt-4 grid grid-cols-1 gap-2 type-body leading-relaxed sm:grid-cols-2">
        <li className="border-border rounded-xl border px-3.5 py-2.5">
          The word {BRAND_BETA_TAG.text} in {BRAND_BETA_TAG.family} ({BRAND_BETA_TAG.weight}),{" "}
          {BRAND_BETA_TAG.sizeOfWrittenWordmark} of the written word&apos;s size, never under{" "}
          {BRAND_BETA_TAG.floorPx}px. The pill is {BRAND_BETA_TAG.pill.height} high with a{" "}
          {BRAND_BETA_TAG.pill.stroke} line, {BRAND_BETA_TAG.gap} away from the word, all in the
          tag&apos;s own size.
        </li>
        <li className="border-border rounded-xl border px-3.5 py-2.5">
          {BRAND_BETA_TAG.clearSpace}
        </li>
        <li className="border-border rounded-xl border px-3.5 py-2.5">
          Only the {BRAND_BETA_TAG.lockups.join(" and the ")} lockups take it. Drawn files:
          wordmark-beta-*.svg (min {BRAND_BETA_TAG.minSize.wordmarkPx}px wide) and
          logo-horizontal-beta-*.svg (min {BRAND_BETA_TAG.minSize.horizontalPx}px wide); under
          those, use the component.
        </li>
        <li className="border-border rounded-xl border px-3.5 py-2.5">
          The tag takes the wordmark&apos;s colour, word and pill: never a fill, an action or a
          status colour.
        </li>
      </ul>
    </Section>
  );
}
