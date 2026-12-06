// The default card, kept once per account on this browser (MESITA-4124,
// MESITA-6083): the card a voucher checkout, the pay sheet and Payment methods
// preselect. A signed-out browser keeps none, and the next account never
// inherits the last one's. The typed bill's draft left with its screen
// (MESITA-4928).

const LAST_CARD_KEY = "mesita.pay.last-card.";
// The retired browser-wide key, dropped the first time a card is read.
const RETIRED_KEY = "mesita.pay.last-card";

function store(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readLastCard(user: string | null): string | null {
  if (!user) return null;
  try {
    const s = store();
    s?.removeItem(RETIRED_KEY);
    const id = s?.getItem(LAST_CARD_KEY + user);
    return id && id.length > 0 && id.length <= 128 ? id : null;
  } catch {
    return null;
  }
}

export function writeLastCard(user: string | null, cardId: string | null) {
  if (!user || !cardId) return;
  try {
    store()?.setItem(LAST_CARD_KEY + user, cardId);
  } catch {
    /* storage can be blocked */
  }
}
