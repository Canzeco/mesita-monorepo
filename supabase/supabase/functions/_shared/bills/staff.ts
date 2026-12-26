// The phone that verified a bill, as a hash (MESITA-3707); pay-bill-staff.ts
// keeps the waiter's device hash (MESITA-5239).

import { sha256Hex } from "../core/hash.ts";

/** The hash a bill keeps of the phone that verified it: its device id,
 *  never the token. */
export function staffDeviceHash(jti: string): Promise<string> {
  return sha256Hex(`staff-jti:${jti}`);
}
