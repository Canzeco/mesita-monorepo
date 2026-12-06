import { money } from "@/lib/api/wallet";

// A PLACE'S CREDITS CARD, AS DATA (MESITA-3511's Loyalty Card). Since
// MESITA-3741 nothing draws the payment-card face: the Wallet lists a card as
// a row (WalletLists' CreditsRow) and its page shows the amounts as a plain
// card (PlaceCredit). The amount is the server's, chosen by `cardAmount`.

export type WalletCardModel = {
  key: string;
  name: string;
  photo: string | null;
  currency: string;
  available_cents: number;
  pending_cents: number;
};

export function walletCardLabel(card: WalletCardModel): string {
  const pending = card.pending_cents > 0 ? `, ${money(card.pending_cents, card.currency)} pending` : "";
  return `${card.name}: ${money(card.available_cents, card.currency)} in credits${pending}`;
}
