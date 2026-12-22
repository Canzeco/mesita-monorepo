// THE DOORS THAT REFUSE (MESITA-7700). A capability is hidden in the apps and
// the back end keeps running (Pato: "you only hide it in the UI"). The one
// exception: the doors that START something new (a purchase, a bid, a bill, a
// reservation) refuse, because an older phone build still draws the button. This is the list
// of those doors, and the check that each one asks before its product work.
// What `capabilityRefusal` answers is capabilities.test.ts.
//
// NOT ON THE LIST, on purpose: money already in flight keeps settling (a bid
// cancel or accept, a bill's send and close, cash received, webhooks, the
// scheduled jobs), and a reservation already made can still be changed, cancelled or
// confirmed.
import { assert } from "jsr:@std/assert@1";
import type { CapabilityName } from "./capabilities.ts";

const DOORS: Record<CapabilityName, readonly string[]> = {
  reservations: ["consumer-reservation-create"],
  payments: [
    "consumer-voucher-buy",
    "consumer-bid-send",
    "consumer-gift-send",
    "consumer-pay-code-get",
    "service-sign-in",
    "service-bill-open",
    "business-payment-onboarding-start",
  ],
  premier: [
    "business-premier-start",
    "consumer-premier-refill-start",
    "consumer-premier-anonymous-start",
    "consumer-premier-upgrade-start",
  ],
  // Nothing is built: the first Card door is listed here the day it exists.
  card: [],
  // Rewards is born behind its switch, so every door refuses, reads included.
  rewards: [
    "business-rewards-get",
    "business-rewards-save",
    "business-rewards-members-list",
    "consumer-reward-card-get",
    "consumer-reward-join",
    "consumer-reward-leave",
    "service-reward-scan",
    "service-reward-redeem",
  ],
};

for (const [name, doors] of Object.entries(DOORS)) {
  for (const door of doors) {
    Deno.test(`${door} refuses when Capabilities hides ${name}`, async () => {
      const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
      const ask = new RegExp(`const off = await capabilityRefusal\\((?:ctx\\.)?admin, "${name}"\\);\\s*if \\(off\\) return off;`);
      const at = src.search(ask);
      assert(at >= 0, `${door} does not ask capabilityRefusal(…, "${name}") and return its answer`);
      // Before the product work: no RPC and no Stripe call runs ahead of it.
      const before = src.slice(src.indexOf("serveJson("), at);
      assert(!/\.rpc\(|stripe\.\w+\.\w+\(/i.test(before), `${door} does product work before it asks`);
    });
  }
}
