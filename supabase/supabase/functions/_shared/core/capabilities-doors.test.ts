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

const DOORS: Record<Exclude<CapabilityName, "rewards">, readonly string[]> = {
  reservations: ["consumer-reservation-create"],
  payments: [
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
};

// REWARDS asks per place, strictly (MESITA-7731): the switch, or the list of
// test places, and a failed read is try again. What each door asks:
//   openGate         refuses unless Rewards is on at the place
//   readRewardsGate  answers a card its guest holds even while it is off
//   scanCard · redeemCard   scan.ts holds the order, pinned in scan.test.ts
//   checkJoin        join.ts holds the order: openGate first, pinned below
//   none             a guest can always leave
const REWARD_DOORS: Record<string, RegExp | null> = {
  "business-notices-send": /const gate = await openGate\(admin, placeId\);\s*if \(gate instanceof Response\) return gate;/,
  "business-notices-list": /const gate = await openGate\(admin, placeId\);\s*if \(gate instanceof Response\) return gate;/,
  "business-rewards-get": /const gate = await openGate\(admin, placeId\);\s*if \(gate instanceof Response\) return gate;/,
  "business-rewards-save": /const gate = await openGate\(admin, placeId\);\s*if \(gate instanceof Response\) return gate;/,
  "business-rewards-members-list": /const gate = await openGate\(admin, placeId\);\s*if \(gate instanceof Response\) return gate;/,
  "business-rewards-events-list": /const gate = await openGate\(admin, placeId\);\s*if \(gate instanceof Response\) return gate;/,
  "business-rewards-sheet-get": /const gate = await openGate\(admin, placeId\);\s*if \(gate instanceof Response\) return gate;/,
  "consumer-reward-join": /const secret = await checkJoin\(join, [^;]+\);\s*if \(secret instanceof Response\) return secret;/,
  "consumer-reward-card-get": /const gate = await readRewardsGate\(admin, placeId\);\s*if \(!gate\) return tryAgainRefusal\(\);/,
  "service-reward-scan": /return await scanCard\(scanDeps\(/,
  "service-reward-redeem": /return await redeemCard\(scanDeps\(/,
  "consumer-reward-leave": null,
};
const PRODUCT_WORK = /\.rpc\(|stripe\.\w+\.\w+\(|callRewardRpc\(|writeJoin\(|read(RewardPlace|RewardSettings|Membership|JoinProfile|BusinessRewards)\(|listMembers\(|listRewardEvents\(/i;

for (const [door, ask] of Object.entries(REWARD_DOORS)) {
  if (!ask) {
    Deno.test(`${door} asks no switch: what a guest holds is theirs to give up`, async () => {
      const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
      assert(!/openGate|readRewardsGate|capabilityRefusal|readSwitches|readCapabilities/.test(src), `${door} asks a switch`);
    });
    continue;
  }
  Deno.test(`${door} asks whether Rewards is on at the place before its work`, async () => {
    const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
    const at = src.search(ask);
    assert(at >= 0, `${door} does not ask ${ask}`);
    assert(!PRODUCT_WORK.test(src.slice(src.indexOf("serveJson("), at)), `${door} does product work before it asks`);
  });
}

Deno.test("a card nobody can sign is not joined: checkJoin asks the switch, then the key, and never writes", async () => {
  const src = await Deno.readTextFile(new URL("../rewards/join.ts", import.meta.url));
  const check = src.slice(src.indexOf("export async function checkJoin("), src.indexOf("export async function writeJoin("));
  const gate = check.search(/const gate = await openGate\(admin, input\.placeId\);\s*if \(gate instanceof Response\) return gate;/);
  const key = check.search(/const secret = requireCardSecret\(ctx\.fnName\);\s*if \(secret instanceof Response\) return secret;/);
  assert(gate >= 0 && key > gate, "checkJoin does not ask the switch, then the key");
  assert(!/callRewardRpc\(|\.rpc\(|\.insert\(|\.upsert\(/.test(check), "checkJoin writes");
});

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

// MESITA-7728: the buy door asks through heldPurchaseDoor, which refuses every
// tap while Payments is off except a request id that already has the guest's
// purchase (answered from that purchase; nothing opens). What it answers is
// _shared/wallet/payments-off.test.ts.
Deno.test("consumer-voucher-buy asks the Payments door before any product work, and returns its refusal", async () => {
  const src = await Deno.readTextFile(new URL("../../consumer-voucher-buy/index.ts", import.meta.url));
  const at = src.search(/const door = await heldPurchaseDoor\(admin, userId, [^;]+\);\s*if \("refuse" in door\) return door\.refuse;/);
  assert(at >= 0, "consumer-voucher-buy does not ask heldPurchaseDoor and return its refusal");
  const before = src.slice(src.indexOf("serveJson("), at);
  assert(!/\.rpc\(|stripe\.\w+\.\w+\(|buyVoucher\(|return json\(|return bodyRes/i.test(before), "consumer-voucher-buy answers or works before it asks");
  assert(/buyVoucher\(admin, userId, \{[^}]*heldOnly: door\.heldOnly[^}]*\}\)/.test(src), "the buy is not told that only a held purchase may answer");
});
