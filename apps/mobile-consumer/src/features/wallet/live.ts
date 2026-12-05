import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import { LIVE, useLiveEvent } from "@/lib/realtime";

import { WALLET_KEY } from "./api";

// THE BALANCE IS LIVE (MESITA-5814, the web's MESITA-5803): the database
// tells the guest's channel `{ kind: "balance", id: <place id> }` when their
// money at a place changed (a voucher credited, a gift, a refund, a pay) or
// Pending credit turned Available. No amount travels: the wallet and the Pay
// tab's credits are read again and the server's answer is what they draw.
// The root layout mounts this once. One write can send a few events (a
// voucher and its bonus): they are one re-read a moment later.

/** Events this close together are one re-read. */
const FOLD_MS = 300;

export function useWalletLive(): void {
  const client = useQueryClient();
  const fold = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLiveEvent(LIVE.balance, () => {
    if (fold.current) return;
    fold.current = setTimeout(() => {
      fold.current = null;
      void client.invalidateQueries({ queryKey: WALLET_KEY });
      void client.invalidateQueries({ queryKey: ["pay-credits"] });
    }, FOLD_MS);
  });
}
