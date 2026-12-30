import { cache } from "react";
import { getIdentity } from "@/lib/api/identity";

// One identity read per request: the console layout and its pages each ask,
// one EF call happens.
export const getIdentityCached = cache(getIdentity);

/** Whether one feature flag is on (MESITA-5537), as the server answered in
 *  this request's identity read. A failed read, or a flag the server did not
 *  send, reads as off. */
export async function flagOn(name: "business_language" | "realtime" | "bids" | "commerce_terminate" | "special_vouchers" | "place_notices"): Promise<boolean> {
  const identity = await getIdentityCached();
  return identity.ok && identity.data.flags[name] === true;
}
