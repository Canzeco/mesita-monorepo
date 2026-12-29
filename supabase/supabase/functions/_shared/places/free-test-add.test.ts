// The free test add (MESITA-8121) spends Google and AI money on a public page:
// whatever a gate refuses must create nothing.

import { assertEquals } from "jsr:@std/assert@1";
import type { CreatePlaceOutcome } from "./create-place.ts";
import { FREE_TEST_ENDS, freeTestAdd, type FreeTestDeps, freeTestOpen } from "./free-test-add.ts";

const PLACE = { id: "11111111-1111-4111-8111-111111111111", slug: "strana", name: "Strana", state: "building" };
const MADE: CreatePlaceOutcome = { ok: true, place: PLACE, enrichment: { photoCount: 1, building: true } };

function run(over: Partial<FreeTestDeps> = {}) {
  const calls: string[] = [];
  const say = <T>(name: string, answer: T) => () => {
    calls.push(name);
    return Promise.resolve(answer);
  };
  const deps: FreeTestDeps = {
    open: () => Promise.resolve(true),
    addsOn: () => Promise.resolve(true),
    find: () => Promise.resolve(null),
    paymentRunning: () => Promise.resolve(false),
    takeAddress: say("address", true),
    takeDay: say("day", true),
    giveDayBack: say("back", null),
    ...over,
    create: () => {
      calls.push("create");
      return (over.create ?? (() => Promise.resolve(MADE)))();
    },
  };
  return freeTestAdd(deps).then((answer) => ({ answer, calls }));
}

Deno.test("a new place is made once, counted first, and answers as building", async () => {
  const { answer, calls } = await run();
  assertEquals(calls, ["address", "day", "create"]);
  assertEquals(answer, { status: 200, body: { ok: true, exists: true, place: { id: PLACE.id, slug: "strana", building: true } } });
});

Deno.test("every refusal creates nothing", async () => {
  const no = () => Promise.resolve(false);
  const cases: [Partial<FreeTestDeps>, string][] = [
    [{ open: no }, "not_available"],
    [{ addsOn: no }, "create_off"],
    [{ paymentRunning: () => Promise.resolve(true) }, "payment_running"],
    [{ takeAddress: no }, "slow_down"],
    [{ takeDay: no }, "test_limit"],
  ];
  for (const [over, code] of cases) {
    const { answer, calls } = await run(over);
    assertEquals(answer.body.code, code);
    assertEquals(calls.includes("create"), false, code);
  }
});

Deno.test("a held place opens and spends no slot", async () => {
  const { answer, calls } = await run({ find: () => Promise.resolve({ ...PLACE, state: "active" }) });
  assertEquals(calls, []);
  assertEquals(answer.body.place, { id: PLACE.id, slug: "strana" });
});

Deno.test("the day's slot goes back on a refusal, never after a server error", async () => {
  const fail = (status: number, code: string) => () => Promise.resolve<CreatePlaceOutcome>({ ok: false, status, body: { ok: false, code } });
  assertEquals((await run({ create: fail(422, "category_not_on_mesita") })).calls, ["address", "day", "create", "back"]);
  assertEquals((await run({ create: fail(503, "google_unreachable") })).calls, ["address", "day", "create"]);
});

Deno.test("the test is off without its flag and after its end date", async () => {
  // deno-lint-ignore no-explicit-any
  const admin = (flags: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { feature_flags: flags }, error: null }) }) }) }) }) as any;
  const end = Date.parse(FREE_TEST_ENDS);
  assertEquals(await freeTestOpen(admin({ free_test_add: true }), end - 1), true);
  assertEquals(await freeTestOpen(admin({ free_test_add: true }), end), false);
  assertEquals(await freeTestOpen(admin({}), end - 1), false);
});
