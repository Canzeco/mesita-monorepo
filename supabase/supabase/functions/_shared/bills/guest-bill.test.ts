// MESITA-6165: the guest's answer to a bill (accept, decline, cancel), at the
// door: whose bill it may touch and what it sends the RPCs. The SQL's own
// rules are pinned by pgTAP; here the ownership gate and the arguments.
import { assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { answerBill } from "./guest-bill.ts";

const USER = { id: "guest-1" };
const BILL_ID = "00000000-0000-4000-8000-000000006165";
const row = (consumer_id: string) => ({ id: BILL_ID, consumer_id, place_id: "p", livemode: false, status: "sent", version: 4, deadline_at: "2099-01-01T00:00:00Z" });

function setup(owner: string, rpc: (name: string) => Record<string, unknown> = () => ({ ok: true, outcome: "accepted" })) {
  return fakeAdmin({
    rpc: (name) => ({ data: rpc(name) }),
    table: (op) => op.table === "pay_bills" && op.kind === "select" ? { data: row(owner) } : { data: [] },
  });
}

async function answer(fake: ReturnType<typeof setup>, action: unknown, version: unknown = 4) {
  const { log } = console;
  console.log = () => {};
  try {
    const res = await answerBill(fake.client, USER, { billId: BILL_ID, action, version });
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  } finally {
    console.log = log;
  }
}

Deno.test("cancel on another guest's bill answers gone and never calls pay_bill_end", async () => {
  const fake = setup("guest-2");
  const r = await answer(fake, "cancel");
  assertEquals([r.status, r.body.code], [404, "gone"]);
  assertEquals(fake.rpcs.length, 0);
});

Deno.test("cancel on the guest's own bill ends it as the guest, scoped to them", async () => {
  const fake = setup(USER.id, () => ({ ok: true, outcome: "ended", ended_by: "guest", left_by: null }));
  const r = await answer(fake, "cancel");
  assertEquals([r.status, r.body.outcome], [200, "cancelled"]);
  assertEquals(fake.rpcs.map((c) => c.name), ["pay_bill_end"]);
  assertEquals([fake.rpcs[0].args.p_by, fake.rpcs[0].args.p_consumer_id, fake.rpcs[0].args.p_place_id], ["guest", USER.id, null]);
});

Deno.test("accept sends the user's id and the on-screen version, and no dead window argument", async () => {
  const fake = setup(USER.id);
  const r = await answer(fake, "accept", 4);
  assertEquals(r.status, 200);
  assertEquals(fake.rpcs.map((c) => c.name), ["pay_bill_accept"]);
  const a = fake.rpcs[0].args;
  assertEquals([a.p_bill_id, a.p_consumer_id, a.p_version], [BILL_ID, USER.id, 4]);
  assertEquals("p_window_minutes" in a, false);
  // MESITA-7096: a build that never says spends the credit, as before.
  assertEquals([a.p_use_credits, a.p_max_credit_cents], [true, null]);
});

Deno.test("decline sends the on-screen version; not_mine marks it; a cancel's version is never sent", async () => {
  const d = setup(USER.id, () => ({ ok: true, outcome: "declined" }));
  await answer(d, "decline", 4);
  assertEquals([d.rpcs[0].name, d.rpcs[0].args.p_version, d.rpcs[0].args.p_not_mine], ["pay_bill_decline", 4, false]);
  const n = setup(USER.id, () => ({ ok: true, outcome: "declined" }));
  await answer(n, "not_mine", 4);
  assertEquals([n.rpcs[0].args.p_version, n.rpcs[0].args.p_not_mine], [0, true]);
});

Deno.test("a guest who declines a bill they already accepted hears their own sentence, not the waiter's", async () => {
  const fake = setup(USER.id, () => ({ ok: false, code: "accepted" }));
  const r = await answer(fake, "decline", 4);
  assertEquals([r.status, r.body.code, r.body.error], [409, "accepted", "You already accepted this bill"]);
});
