import { cache } from "react";
import { notFound } from "next/navigation";
import { getIdentity } from "@/lib/api/identity";
import { CAPABILITY_DEFAULTS, type Capabilities, type CapabilityName } from "@/lib/routes";

// One identity read per request: the console layout and its pages each ask,
// one EF call happens.
export const getIdentityCached = cache(getIdentity);

/** Whether one feature flag is on (MESITA-5537), as the server answered in
 *  this request's identity read. A failed read, or a flag the server did not
 *  send, reads as off. */
export async function flagOn(name: "business_language" | "realtime" | "bids" | "commerce_terminate"): Promise<boolean> {
  const identity = await getIdentityCached();
  return identity.ok && identity.data.flags[name] === true;
}

/** Mesita's capabilities (MESITA-7700), as the server answered in this
 *  request's identity read. A failed read reads as the defaults: a capability
 *  is a product that exists, so only a real "off" hides it. */
export async function getCapabilities(): Promise<Capabilities> {
  const identity = await getIdentityCached();
  return identity.ok ? identity.data.capabilities : CAPABILITY_DEFAULTS;
}

/** Whether one capability is on. */
export async function capabilityOn(name: CapabilityName): Promise<boolean> {
  return (await getCapabilities())[name];
}

/** A page of a capability that is off answers 404, like any unknown address. */
export async function requireCapability(name: CapabilityName): Promise<void> {
  if (!(await capabilityOn(name))) notFound();
}
