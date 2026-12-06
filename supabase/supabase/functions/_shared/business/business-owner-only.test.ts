// MESITA-3120/3123: an editor edits the profile; only the owner (or Mesita
// staff) manages the team and the place's money. Each owner-only door asks
// canManage before it writes anything.
import { assert } from "jsr:@std/assert@1";

const DOORS = [
  "business-editor-invite",
  "business-member-remove",
  "business-owner-transfer",
  // Owners refund their own place's rows (MESITA-3381).
  "business-payment-refund",
  // Monitor lists and payouts (MESITA-4538): owner and staff only.
  "business-place-monitor-list",
  "business-place-customers-list",
  "business-place-payouts-get",
  // The owner signs the waiters' phones out (MESITA-6209).
  "business-waiter-sessions-revoke",
];

for (const door of DOORS) {
  Deno.test(`${door} refuses editors before it does anything after the access check`, async () => {
    const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
    const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    const access = code.indexOf("await requirePlaceAccess(");
    assert(access > 0, `${door} reads the caller's access`);
    const gate = code.indexOf("canManage(access.role)");
    assert(gate > access, `${door} calls canManage after the access read`);
    // MESITA-6171: the first await after the access read is the door's own
    // work (a write, an rpc, a handler); canManage must come before it.
    const next = code.indexOf("await ", access + "await requirePlaceAccess(".length);
    assert(next < 0 || gate < next, `${door}: canManage comes before the first await after requirePlaceAccess`);
  });
}
