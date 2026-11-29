// The waiter's sign-in try key (MESITA-3306, MESITA-3535): a wrong code is
// keyed by an HMAC of the client address, never the address in clear.
// MESITA-5239: the waiter's charge and its try locks are gone;
// visit-web-sign-in uses what is left.

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The client address as the platform's edge saw it. Probed live on
 *  2026-11-09 (MESITA-3535): Cloudflare sets cf-connecting-ip and refuses a
 *  request that sends its own (error 1000); the Supabase edge overwrites
 *  x-real-ip with the same address; x-forwarded-for arrives exactly as the
 *  client wrote it, nothing appended, so it is never read. */
export function clientAddress(headers: Headers): string {
  return headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

/** HMAC-SHA256 of the address under a key derived from the service role
 *  key: the address never lands in clear, and the hash is useless without
 *  the key. */
export async function staffTryKey(serviceKey: string, address: string): Promise<string> {
  const keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`charge-addr-key:${serviceKey}`)));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(address));
  return hex(new Uint8Array(sig));
}
