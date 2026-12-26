// The one SHA-256 of a text, as hex (MESITA-7911). Stored rows are keyed by
// its output (pay codes, tab tokens, staff devices, legacy gift keys, claim
// codes, guarantor links, signed terms), the voice agents' drift and deploy
// checks compare it (agentHash, specHash), a stamp card picture's storage
// path carries its first 12 characters as the photo's version, and the
// sign-in SMS status door checks Twilio's bodySHA256 against it. So it never
// changes: the text's UTF-8 bytes in, 64 lower-case hex characters out, no
// salt, no prefix and no truncation. A caller that wants a prefix puts it in
// the text; one that wants fewer characters cuts them itself.
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
