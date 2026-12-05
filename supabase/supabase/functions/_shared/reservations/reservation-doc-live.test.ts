// The write door tells the guest's screens (MESITA-5800): a landed write
// that can move what Bookings shows (the stored status, the booking call
// starting or ending) sends one `{ kind: "reservation", id }` to the guest's
// own topic and nothing else; a write whose guards failed, or that touches
// nothing the guest sees, sends nothing; and a failed publish never fails
// the write. The nudge runs past the write's answer (MESITA-5890): the
// tests wait for it with guestTellsSettled.
//
// A real supabase-js client runs against a stub fetch, so the test sees the
// requests PostgREST and Realtime would get.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { guestTellsSettled, touchesGuestView, writeReservation } from "./reservation-doc.ts";

const GUEST = "00000000-0000-4000-8000-00000000c580";
const TICKET = "00000000-0000-4000-8000-00000000d580";

type Seen = { url: string; body: unknown };

function stubbed(opts: {
  applied?: boolean;
  flags?: unknown;
  broadcast?: () => Response;
  /** The guest's read waits for this. */
  hold?: Promise<void>;
}) {
  const seen: Seen[] = [];
  const json = (v: unknown, status = 200) =>
    new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
  const fetchStub = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const text = await req.text();
    seen.push({ url: req.url, body: text ? JSON.parse(text) : null });
    if (req.url.includes("/rest/v1/rpc/reservation_write")) return json(opts.applied ?? true);
    if (req.url.includes("/rest/v1/app_config")) {
      return json({ feature_flags: opts.flags ?? { realtime: true } });
    }
    if (req.url.includes("/rest/v1/reservations")) {
      if (opts.hold) await opts.hold;
      const row = { consumer_id: GUEST };
      const one = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object");
      return json(one ? row : [row]);
    }
    if (req.url.includes("/realtime/v1/api/broadcast")) {
      return opts.broadcast ? opts.broadcast() : new Response(null, { status: 202 });
    }
    return new Response("unexpected", { status: 500 });
  };
  const admin = createClient("https://stub.supabase.co", "service-key-for-the-test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub as typeof fetch },
    realtime: { fetch: fetchStub as typeof fetch },
    // deno-lint-ignore no-explicit-any
  } as any) as SupabaseClient;
  const broadcasts = () => seen.filter((s) => s.url.includes("/realtime/"));
  return { admin, seen, broadcasts };
}

/** The messages a broadcast request carries. */
function messages(body: unknown): Array<{ topic: string; event: string; payload: unknown }> {
  return ((body as { messages?: unknown[] })?.messages ?? []) as Array<
    { topic: string; event: string; payload: unknown }
  >;
}

Deno.test("a call that starts tells the guest's own topic, with the kind and the id only", async () => {
  const { admin, broadcasts } = stubbed({});
  const res = await writeReservation(admin, {
    mode: "update",
    id: TICKET,
    patch: { attempts_state: "running" },
    match: { state: "pending" },
  });
  assert(res.ok);
  await guestTellsSettled();
  const sent = broadcasts();
  assertEquals(sent.length, 1);
  const [m] = messages(sent[0].body);
  assertEquals(m.topic, `user:${GUEST}`);
  assertEquals(m.payload, { kind: "reservation", id: TICKET });
});

Deno.test("a call that ends, and a stored status that changes, each tell the guest", async () => {
  for (
    const patch of [{ attempts_state: "answered", state: "confirmed" }, { attempts_state: "scheduled" }, {
      state: "cancelled",
    }]
  ) {
    const { admin, broadcasts } = stubbed({});
    const res = await writeReservation(admin, { mode: "update", id: TICKET, patch: patch as never });
    assert(res.ok, JSON.stringify(patch));
    await guestTellsSettled();
    assertEquals(broadcasts().length, 1, JSON.stringify(patch));
  }
});

Deno.test("a write whose guards failed changed nothing and tells no one", async () => {
  const { admin, broadcasts, seen } = stubbed({ applied: false });
  const res = await writeReservation(admin, {
    mode: "update",
    id: TICKET,
    patch: { state: "confirmed" },
    match: { run_id: "00000000-0000-4000-8000-000000000001" },
  });
  assert(res.ok);
  await guestTellsSettled();
  assertEquals(broadcasts().length, 0);
  assertEquals(seen.filter((s) => s.url.includes("/rest/v1/reservations")).length, 0);
});

Deno.test("a write the guest cannot see (a claim, a note) tells no one", async () => {
  const { admin, broadcasts, seen } = stubbed({});
  const res = await writeReservation(admin, {
    mode: "update",
    id: TICKET,
    patch: { claimed_at: null, outcome_note: "a note" },
  });
  assert(res.ok);
  await guestTellsSettled();
  assertEquals(broadcasts().length, 0);
  assertEquals(seen.filter((s) => s.url.includes("/rest/v1/reservations")).length, 0);
});

Deno.test("with the realtime flag off nothing is sent and the write lands as before", async () => {
  const { admin, broadcasts } = stubbed({ flags: { realtime: false } });
  const res = await writeReservation(admin, { mode: "update", id: TICKET, patch: { state: "declined" } });
  assert(res.ok);
  await guestTellsSettled();
  assertEquals(broadcasts().length, 0);
});

Deno.test("a publish Realtime refuses never fails the write", async () => {
  const { admin, broadcasts } = stubbed({ broadcast: () => new Response("down", { status: 503 }) });
  const res = await writeReservation(admin, { mode: "update", id: TICKET, patch: { state: "declined" } });
  assert(res.ok);
  await guestTellsSettled();
  assertEquals(broadcasts().length >= 1, true);
});

Deno.test("touchesGuestView: status and call fields yes; claims, logs and notes no", () => {
  for (const k of ["state", "attempts_state", "reserved_at", "alternatives", "change_state"]) {
    assert(touchesGuestView({ [k]: null }), k);
  }
  for (const k of ["claimed_at", "run_id", "outcome_note", "notice_state", "reminder_state", "call_attempts"]) {
    assert(!touchesGuestView({ [k]: null }), k);
  }
});

Deno.test("the write answers without waiting for the nudge (MESITA-5890)", async () => {
  let release: () => void = () => {};
  const hold = new Promise<void>((r) => (release = r));
  // The guest's read hangs until released: a write that waited for the nudge
  // would never answer.
  const { admin, broadcasts } = stubbed({ hold });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((r) => (timer = setTimeout(() => r("timeout"), 1000)));
  const res = await Promise.race([
    writeReservation(admin, { mode: "update", id: TICKET, patch: { state: "declined" } }),
    timeout,
  ]);
  clearTimeout(timer);
  assert(res !== "timeout" && res.ok);
  assertEquals(broadcasts().length, 0);
  release();
  await guestTellsSettled();
  assertEquals(broadcasts().length, 1);
});
