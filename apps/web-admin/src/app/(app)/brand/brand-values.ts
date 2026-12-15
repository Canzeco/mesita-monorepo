// Brand › the values the sections read: action names and product nouns from the
// glossary, catalog statuses by colour, the type steps and ramp steps the page
// shows, and the Voice rules. All derived from generated outputs; nothing typed.

import {
  BRAND_PINK_RAMP,
  BRAND_ROLES,
  BRAND_TYPE_SCALE,
  BRAND_TYPE_WEIGHTS,
} from "@/components/brand/brand-data";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { TICKET_TYPES, ticketStatuses, type TicketType } from "@mesita/place-profile/lib/ticket-catalog";
import glossary from "../../../../../../assets/i18n/glossary.json";

// The action colours carry no display name in brand.json; their names are
// glossary.json's actionNames, keyed by the action's brand.json key, as the
// product nouns below are its productNouns (MESITA-5902): one file, which a
// glossary-only commit rebuilds Admin for (apps/web-admin/vercel.json).
export const ACTION_NAMES: Record<string, string> = glossary.actionNames;
export const actionName = (token: string) => ACTION_NAMES[token.replace(/^--action-/, "")] ?? token;

/** Every catalog status drawn in one colour, once per label, with the ticket type that holds it. */
export function statusesOf(color: string): { type: TicketType; key: string; label: string }[] {
  const seen = new Set<string>();
  const out: { type: TicketType; key: string; label: string }[] = [];
  for (const type of TICKET_TYPES) {
    for (const s of ticketStatuses(type)) {
      if (s.color !== color || seen.has(s.label)) continue;
      seen.add(s.label);
      out.push({ type, key: s.key, label: s.label });
    }
  }
  return out;
}

export const WORDMARK_STEP = BRAND_TYPE_SCALE.find((s) => s.step === "3xl") ?? BRAND_TYPE_SCALE[0];
export const SMALL_STEP = BRAND_TYPE_SCALE.find((s) => s.step === "sm") ?? BRAND_TYPE_SCALE[0];
export const BOLD = BRAND_TYPE_WEIGHTS.find((w) => w.name === "bold") ?? BRAND_TYPE_WEIGHTS[0];

/** The ramp step a role points at ("pink.600" → the 600 row), from brand-data. */
export function rampStepOf(token: string) {
  const ref = BRAND_ROLES.find((r) => r.token === token)?.ref ?? "";
  const step = Number(ref.replace(/^pink\./, ""));
  return BRAND_PINK_RAMP.find((s) => s.step === step) ?? null;
}
export const PINK_STEP = rampStepOf("--brand-pink");
export const PINK_TEXT_STEP = rampStepOf("--brand-pink-text");

// How Mesita writes. Each line is a rule an agent copies, with where it is
// enforced. The amounts are drawn by the one money formatter every screen uses.
export const VOICE: { rule: string; detail: string }[] = [
  {
    rule: "English is the base.",
    detail:
      "Every string is written in English first. Spanish and Brazilian Portuguese are made from the English catalog and the glossary, and a person reviews them.",
  },
  {
    rule: "Spanglish by design.",
    detail:
      "Navigation, buttons, product names and every ticket status stay in English in every language. Only explanations and longer text are translated. The words below never change; `deno task check-glossary` holds every catalog to them.",
  },
  {
    rule: "Every amount carries its currency.",
    detail: `${moneyLabel(100000, "MXN")} or ${moneyLabel(100000, "USD")}, never a bare $1,000: the currency first, and a whole amount has no cents. Write it with moneyLabel, in the UI, in notifications, in logs and in exports.`,
  },
  {
    rule: "Mesita is a Beta.",
    detail:
      "The word is Beta: never alpha, never BETA, and the tag says it once per screen beside the wordmark.",
  },
  {
    rule: "The product nouns are spelled one way.",
    detail:
      "Capitals included, as below. If a word is not in docs/vocabulary, it is not a Mesita word.",
  },
];

export const PRODUCT_NOUNS: readonly string[] = glossary.productNouns;
