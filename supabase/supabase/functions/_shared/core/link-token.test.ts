// The calendar feed's token (MESITA-3954) is the only key to a guest's
// reservations: pin that it is long, base64url and unguessable-shaped.

import { assert } from "jsr:@std/assert@1";
import { newLinkToken } from "./link-token.ts";

Deno.test("a new link token is 43 base64url characters", () => {
  const t = newLinkToken();
  assert(/^[A-Za-z0-9_-]{43}$/.test(t));
  assert(newLinkToken() !== t);
});
