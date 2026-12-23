import { z } from "zod";

import { callEdge } from "@/lib/edge";

const savedCards = z.object({
  test_mode: z.boolean().catch(false),
  pay_method: z.unknown().optional(),
  cards: z
    .array(
      z.object({
        id: z.string(),
        brand: z.string().catch("card"),
        last4: z.string().catch(""),
        exp_month: z.number().catch(0),
        exp_year: z.number().catch(0),
      }),
    )
    .catch([]),
});

/** The guest's saved cards as the server lists them, expired ones too, and
 *  their stored way to pay. Pay, Buy and Me › Payment methods all read this. */
export function readSavedCards(signal?: AbortSignal): Promise<z.output<typeof savedCards>> {
  return callEdge("consumer-cards-list", {}, savedCards, { signal });
}
