import { plain } from "@/lib/storage";

// THE DEFAULT CARD (MESITA-5989, the web's lastCard store, guest-pay-draft.ts):
// the server keeps only "pay by card"; which saved card is the default is
// this phone's last pick. Payment methods lights that one row, and a
// purchase pays with that same card.

const LAST_CARD = "mesita.pay.lastCard";

/** The query key the remembered card id is read under. */
export const LAST_CARD_KEY = ["last-card"] as const;

export function readLastCard(): Promise<string | null> {
  return plain.get(LAST_CARD).catch(() => null);
}

export function writeLastCard(cardId: string): Promise<void> {
  return plain.set(LAST_CARD, cardId).catch(() => undefined);
}

/** The default card among the usable ones: the remembered one, else the one
 *  in use, else the first. Null when no card is usable. */
export function defaultCardId(cards: { id: string; inUse: boolean }[], remembered: string | null): string | null {
  if (remembered && cards.some((card) => card.id === remembered)) return remembered;
  return (cards.find((card) => card.inUse) ?? cards[0])?.id ?? null;
}
