/** BIDS ARE COMING SOON (MESITA-6839, Pato 2026-12-13): Bids are not live at
 *  launch. The `bids` flag is off, so the server answers every bid door 404
 *  and Business shows no Bids; the guest still sees Bid Credits, marked
 *  Coming soon, and a tap opens a page of words on how bids will work, never
 *  the bid flow, ending in Tell me when it's ready (MESITA-7224). To turn
 *  Bids on: docs/bids/launching-bids.md. */
export const BIDS_SOON = true;

/** Where a Bid Credits tap goes. */
export const BID_HREF = BIDS_SOON ? "/pay/bid-soon" : "/pay/bid";
