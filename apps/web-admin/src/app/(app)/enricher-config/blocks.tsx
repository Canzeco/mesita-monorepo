"use client";

import { Chip, Collapsible } from "@/components/admin-ui";
import {
  fmtTime,
  money,
  type CostEstimate,
} from "./cost-model";
import type { CrenupPrompt } from "./actions";

// Crenup's page-local layout kit. Structural only — controls come from
// `@/components/admin-ui`. Two SectionCards own each page; these
// primitives live *inside* a card. A function is a disclosure row, never a
// card of its own.

/** Live spend for one Create run or one Rebuild of one place. Not an input. */
export function FlowEstimate({
  caption,
  estimate,
}: {
  caption: string;
  estimate: CostEstimate;
}) {
  const line = `${money(estimate.perPlace)} a place · ${fmtTime(estimate.perPlaceSecs)}`;
  return (
    <div className="[&>details]:mt-0">
      <Collapsible summary={`Estimate · ${line}`}>
        <ul className="max-w-xl space-y-0.5">
          {estimate.active.map((l) => (
            <li key={l.label} className="text-ds-muted flex justify-between gap-ds-md text-ds-caption-2 leading-snug">
              <span className="min-w-0">{l.label}</span>
              <span className="shrink-0 tabular-nums">{money(l.cost)}</span>
            </li>
          ))}
        </ul>
        <p className="text-ds-muted mt-ds-sm text-ds-caption-2 leading-snug">{caption} Published rates, not a bill.</p>
      </Collapsible>
    </div>
  );
}

/**
 * A function whose only knob lives in Models. Says where, rather than
 * rendering the same control twice — one value must have exactly one home.
 */
export function KnobElsewhere({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-ds-muted m-0 max-w-2xl text-ds-footnote leading-relaxed">
      {children}
    </p>
  );
}

/**
 * What one model is actually TOLD, rendered read-only.
 *
 * The text arrives on `crenupPromptsMeta` from supabase `_shared/enrich/crenup-prompts.ts`,
 * which imports the same constants and builders the pipeline calls — so what an
 * operator reads here is what the vendor receives, and there is no copy to drift.
 *
 * Deliberately NOT a textarea. The Images prompts on this same page ARE editable,
 * so a read-only prompt has to look different at a glance — a control that
 * accepts keystrokes and silently discards them is the bug this shape avoids.
 * `<pre>` is the honest element: selectable and copyable, never focusable as a
 * field.
 */
export function PromptView({
  prompt,
  preset,
}: {
  prompt: CrenupPrompt;
  /** The live Perplexity preset, shown only for the steps that spend it. */
  preset?: string;
}) {
  const vendorLine = preset
    ? `${prompt.vendor} · ${preset}`
    : prompt.vendor;
  return (
    <div className="space-y-ds-lg">
      <div className="flex flex-wrap items-center gap-ds-sm">
        {prompt.agent ? <Chip>{prompt.agent}</Chip> : null}
        <Chip>{vendorLine}</Chip>
        <span className="text-ds-muted text-ds-caption-2">read-only</span>
      </div>
      <p className="text-ds-muted m-0 max-w-2xl text-ds-footnote leading-relaxed">
        {prompt.vendorNote}
      </p>
      <p className="text-ds-muted m-0 max-w-2xl text-ds-footnote leading-relaxed">
        <span className="text-ds-ink font-semibold">Writes.</span>{" "}
        {prompt.writes}
      </p>
      <PromptBlock label="Instructions — sent as the system message">
        {prompt.instructions}
      </PromptBlock>
      <PromptBlock label="Message — built per place; {braces} are filled at run time">
        {prompt.input}
      </PromptBlock>
    </div>
  );
}

/**
 * One verbatim prompt body. Scrolls rather than truncates — a prompt an operator
 * can only read half of answers the question worse than not showing it.
 */
function PromptBlock({
  label,
  children,
}: {
  label: string;
  children: string;
}) {
  return (
    <div>
      <p className="text-ds-muted m-0 mb-ds-sm text-ds-caption-2">{label}</p>
      {/* text-ds-caption-1, not an arbitrary px: this is a block to READ, and a frozen
          px size ignores the operator's own browser font-size setting. */}
      {/* break-words: a long URL or token wraps inside the block, so the
          block never scrolls sideways at 375 px. */}
      <pre className="bg-ds-fill text-ds-ink m-0 max-h-80 overflow-auto rounded-ds-lg border border-ds-separator p-ds-md font-mono text-ds-caption-1 leading-relaxed break-words whitespace-pre-wrap">
        {children}
      </pre>
    </div>
  );
}

/** Grid the control fields share, so every module lines up at the same rhythm. */
export function Fields({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid gap-ds-lg sm:grid-cols-2 lg:grid-cols-3">{children}</div>
  );
}

/**
 * One prompt, tucked behind a disclosure on the function that sends it.
 *
 * Renders NOTHING when the prompt is absent — the GET failed, or the backend
 * stopped shipping that key. An empty disclosure would promise a prompt and
 * then fail to show one, which reads as "there is no prompt here"; silence at
 * least stays honest, and the page already surfaces a load error above.
 */
export function PromptDisclosure({
  prompt,
  preset,
}: {
  prompt: CrenupPrompt | undefined;
  preset?: string;
}) {
  if (!prompt) return null;
  // The summary names the agent when there is one, because that is how the rest
  // of the page and the Place screen refer to this step.
  const who = prompt.agent ? `the ${prompt.agent}` : prompt.label;
  return (
    <Collapsible summary={`What ${who} is told`}>
      <PromptView prompt={prompt} preset={preset} />
    </Collapsible>
  );
}

