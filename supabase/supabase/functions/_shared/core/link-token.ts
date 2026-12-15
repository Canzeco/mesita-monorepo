// Random and signed tokens as URLs carry them: base64url without padding.
// newLinkToken is the secret in a guest's private links (the calendar feed,
// the MCP connector): 32 random bytes, 43 characters.

/** `bytes` as base64url without padding (RFC 4648 §5). */
export function base64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function newLinkToken(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}
