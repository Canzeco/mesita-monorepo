// MESITA-3120/3123: an editor edits the profile; only the owner (or Mesita
// staff) manages the team and the place's money. Each owner-only door asks
// canManage before it writes anything.
import { assert } from "jsr:@std/assert@1";

const DOORS = [
  "business-web-invite-editor",
  "business-web-remove-member",
  "business-web-transfer-owner",
  // Owners refund their own place's rows (MESITA-3381).
  "business-web-refund-payment",
  // Monitor lists and payouts (MESITA-4538): owner and staff only.
  "business-web-list-place-monitor",
  "business-web-list-place-customers",
  "business-web-get-place-payouts",
];

const WRITES = [".insert(", ".update(", ".delete(", ".upsert(", ".rpc("];

for (const door of DOORS) {
  Deno.test(`${door} refuses editors before any write`, async () => {
    const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
    const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    const gate = code.indexOf("canManage(access.role)");
    assert(gate > 0, `${door} calls canManage`);
    for (const w of WRITES) {
      const at = code.indexOf(w);
      if (at >= 0) assert(gate < at, `${door}: canManage comes before ${w}`);
    }
  });
}
