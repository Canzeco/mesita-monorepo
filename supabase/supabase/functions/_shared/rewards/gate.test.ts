// Rewards is off for good (MESITA-8177): nothing new starts, and what a guest
// holds is still theirs. The doors that would write ask openGate first.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { openGate, REWARDS } from "./gate.ts";

const ASKS_FIRST = [
  "business-notices-send", "business-notices-list", "business-rewards-get", "business-rewards-save",
  "business-rewards-members-list", "business-rewards-events-list", "business-rewards-sheet-get",
];
const PRODUCT_WORK = /\.rpc\(|callRewardRpc\(|writeJoin\(|read(RewardPlace|RewardSettings|Membership|JoinProfile|BusinessRewards)\(|listMembers\(|listRewardEvents\(/i;
const ASK = /const gate = openGate\(\);\s*if \(gate instanceof Response\) return gate;/;

Deno.test("Rewards is off: a door that starts something answers 404 not_available", async () => {
  assertEquals(REWARDS.on, false);
  const res = openGate();
  assert(res instanceof Response);
  assertEquals(res.status, 404);
  assertEquals(await res.json(), { ok: false, code: "not_available", capability: "rewards", error: "Rewards are not available right now." });
});

Deno.test("every Rewards door that reads or writes for a place asks before its work", async () => {
  for (const door of ASKS_FIRST) {
    const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
    const at = src.search(ASK);
    assert(at >= 0, `${door} does not ask`);
    assert(!PRODUCT_WORK.test(src.slice(src.indexOf("serveJson("), at)), `${door} works before it asks`);
  }
  const join = await Deno.readTextFile(new URL("./join.ts", import.meta.url));
  const check = join.slice(join.indexOf("export async function checkJoin("), join.indexOf("export async function writeJoin("));
  assert(ASK.test(check), "checkJoin does not ask");
  assert(!/callRewardRpc\(|\.rpc\(|\.insert\(|\.upsert\(/.test(check), "checkJoin writes");
});

Deno.test("a guest can always leave: consumer-reward-leave asks nothing", async () => {
  const src = await Deno.readTextFile(new URL("../../consumer-reward-leave/index.ts", import.meta.url));
  assert(!/openGate|REWARDS/.test(src));
});
