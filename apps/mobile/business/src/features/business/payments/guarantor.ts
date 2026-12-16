import { z } from "zod";

import type { BusinessT } from "../access/words";
import { fullDay } from "./credit";

// The guarantor of the place's Commerce account as the phone reads it
// (MESITA-7125, web-business lib/guarantor.ts): null while the Credit
// Account's text asks for none, for an older server and for a failed read.

export type Guarantor = { state: "needs_contract" | "none" | "invited" | "signed"; invited_at: string | null; signed_at: string | null; legal_name: string | null };

const when = z.string().nullish().transform((v) => v ?? null).catch(null);
export const guarantorSchema = z.object({ required: z.literal(true), state: z.enum(["needs_contract", "none", "invited", "signed"]), invited_at: when, signed_at: when, legal_name: when }).nullish().catch(null);

export function guarantorSays(g: Guarantor, t: BusinessT, lng: string): string {
  if (g.state === "signed") return t("guarantor.signed", { name: g.legal_name ?? "", date: fullDay(g.signed_at, lng) });
  if (g.state === "invited") return t("guarantor.invited", { date: fullDay(g.invited_at, lng) });
  return t(g.state === "none" ? "guarantor.about" : "guarantor.locked");
}
