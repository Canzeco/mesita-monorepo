import type { useRouter } from "expo-router";

/** Done on a ticket's page: back to the list it came from, or, opened from
 *  a link, Tickets on its own tab in place of the page, never a second
 *  Tickets on the stack (MESITA-5315). */
export function backToTickets(router: ReturnType<typeof useRouter>, tab: "visits" | "vouchers" | "gifts" | "bids" | "refunds"): void {
  if (router.canGoBack()) router.back();
  else router.replace({ pathname: "/tickets", params: { tab } });
}
