import { cache } from "react";
import { notFound } from "next/navigation";
import { getIdentity } from "@/lib/api/identity";
import { CAPABILITY_DEFAULTS, capabilitiesAt, tabCapability, tabOn, type Capabilities, type CapabilityName, type PlaceTab } from "@/lib/routes";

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

/** Mesita's capabilities (MESITA-7700), as the server answered in this
 *  request's identity read. A failed read reads as the defaults: a capability
 *  is a product that exists, so only a real "off" hides it. With a place,
 *  that place's own: Rewards is open early at a test place (MESITA-7708). */
export async function getCapabilities(placeId: string | null = null): Promise<Capabilities> {
  const identity = await getIdentityCached();
  return identity.ok ? capabilitiesAt(identity.data.capabilities, identity.data.rewardsTestPlaces, placeId) : CAPABILITY_DEFAULTS;
}

/** Whether one capability is on. */
export async function capabilityOn(name: CapabilityName): Promise<boolean> {
  return (await getCapabilities())[name];
}

/** THE guard of a place page (MESITA-7723): every page calls it with its own
 *  tab, and one whose capability is off answers 404, like any unknown address.
 *  Not in the layout: a layout never sees which page is open and does not run
 *  again between two of them. A page of no capability costs no read. Rewards
 *  passes its place, which may be a test place. */
export async function requireTab(tab: PlaceTab, placeId: string | null = null): Promise<void> {
  if (tabCapability(tab) !== null && !tabOn(tab, await getCapabilities(placeId))) notFound();
}
