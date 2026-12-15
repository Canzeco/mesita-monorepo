// The phone that verified a bill, as a hash (MESITA-3707); pay-bill-staff.ts
// keeps the waiter's device hash (MESITA-5239).

/** The hash a bill keeps of the phone that verified it: its device id,
 *  never the token. */
export async function staffDeviceHash(jti: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`staff-jti:${jti}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
