/**
 * The type scale, as DATA.
 *
 * docs/brand/type-and-voice.md writes the law in ROLES ("eyebrow", "group label", "dense
 * meta"); the code wrote it in PIXELS. That mismatch is why 21 distinct
 * arbitrary sizes accumulated with nothing to bind them to. This module is the
 * binding surface: `globals.css` writes the `type-*` utilities from it, and
 * the ESLint guard's messages name its roles. Edit both apps' copies together.
 *
 * THREE RULES, each learned the hard way:
 *
 * 1. VALUES ARE REM, NEVER PX. `text-[12px]` is frozen at 12px for every
 *    guest; `text-xs` (0.75rem) scales with their browser font-size setting.
 *    Snapping an off-scale size to the nearest PX freezes it the same way —
 *    always snap to a rem token.
 *
 * 2. THE PREFIX IS `type-`, NEVER `text-`. A `cn()` built as
 *    `twMerge(clsx(...))` runs tailwind-merge, which classifies any unrecognized
 *    `text-<word>` as a text COLOUR, so it silently drops the loser:
 *      twMerge("text-eyebrow", "text-white/70")  =>  "text-white/70"
 *    The size vanishes with green typecheck, lint and tests. `type-eyebrow`
 *    passes through untouched. web-admin has no cn(), so it would never
 *    reproduce there — which makes it worse, not better.
 *
 * 3. THIS FILE STAYS PLATFORM-FREE. No CSS, no React, no imports — plain data
 *    is what lets the two copies stay byte-identical.
 *
 * Widening the set is a docs/brand/type-and-voice.md edit first, then this
 * file, in that order and in the same session. A role that exists only in code is drift with a nicer
 * name. (MESITA-1220)
 */

export type TypeRole = {
  /** Utility suffix: `type-<name>`. Must be a word docs/brand/type-and-voice.md uses. */
  name: string;
  /** rem, always. See rule 1. */
  size: string;
  weight?: string;
  tracking?: string;
  transform?: "uppercase";
  /** Which docs/brand/type-and-voice.md role this encodes, for the guard's message. */
  doc: string;
};

/** Sub-`text-xs` sizes the law needs and Tailwind's named scale does not cover. */
export const TYPE_ROLES: readonly TypeRole[] = [
  {
    name: "meta",
    size: "0.625rem", // 10px at root 16 — the FLOOR (docs/brand/type-and-voice.md)
    doc: "docs/brand/type-and-voice.md type-meta: dense meta, the floor",
  },
  {
    name: "label",
    size: "0.6875rem", // 11px
    doc: "docs/brand/type-and-voice.md type-label: group labels, dense chips",
  },
  {
    name: "body",
    size: "0.8125rem", // 13px
    doc: "docs/brand/type-and-voice.md type-body: help text, dense field labels",
  },
  {
    name: "eyebrow",
    size: "0.75rem", // 12px
    weight: "500",
    tracking: "0.14em",
    transform: "uppercase",
    doc: "docs/brand/type-and-voice.md type-eyebrow: the uppercase line above a title",
  },
] as const;

/** Tracking on the uppercase idiom. Two values (docs/brand/type-and-voice.md roles). */
export const LEGAL_TRACKING = ["0.12em", "0.14em"] as const;
