// MESITA-6545: the team's bid pushes. The money rule is pinned in pgTAP
// (bid_team_push_claim.test.sql); here, the TS twin of the stage rule, the
// message's numbers, and that nothing reaches Expo without the claim or after
// the bid stopped being live.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { bidRecipientsFrom, bidTeamMessage, bidTeamStageDue, pushBidStage, runBidPushes, teamRecipients, type TeamBid } from "./bid-team-push.ts";
import type { Post } from "../notifications/push.ts";

const T0 = Date.parse("2027-01-01T12:00:00Z");
const MIN = 60_000;

function bid(over: Partial<TeamBid> = {}): TeamBid {
  return {
    id: "00000000-0000-4000-8000-0000000b0001",
    consumer_id: "00000000-0000-4000-8000-0000000c0001",
    status: "live",
    currency: "mxn",
    amount_cents: 100000,
    start_bps: 10000,
    floor_bps: 2000,
    decay_bps_per_min: 200,
    created_at: new Date(T0).toISOString(),
    expires_at: new Date(T0 + 40 * MIN).toISOString(),
    ...over,
  };
}

Deno.test("stage rule: 1 until minute 20, 2 from minute 20, 3 in the last 5 minutes", () => {
  assertEquals(bidTeamStageDue(bid(), T0), 1);
  assertEquals(bidTeamStageDue(bid(), T0 + 19 * MIN), 1);
  assertEquals(bidTeamStageDue(bid(), T0 + 20 * MIN), 2);
  assertEquals(bidTeamStageDue(bid(), T0 + 35 * MIN - 1000), 2);
  assertEquals(bidTeamStageDue(bid(), T0 + 35 * MIN), 3);
});

Deno.test("stage rule: a fixed bid has one stage, the start, for its whole 10 minutes (MESITA-7662)", () => {
  const fixed = bid({ amount_cents: 200000, start_bps: 6000, floor_bps: 6000, decay_bps_per_min: 0, expires_at: new Date(T0 + 10 * MIN).toISOString() });
  assertEquals(bidTeamStageDue(fixed, T0), 1);
  assertEquals(bidTeamStageDue(fixed, T0 + 5 * MIN), 1);
  assertEquals(bidTeamStageDue(fixed, T0 + 10 * MIN - 1000), 1, "no reminder in its last minutes");
});

Deno.test("stage rule: an odd start - floor halves by truncation, as the SQL", () => {
  // At 1199.7 s the bonus is 6001: the line is 6001 for floor 2001, 6000 for floor 1999.
  assertEquals(bidTeamStageDue(bid({ floor_bps: 2001 }), T0 + 1_199_700), 2);
  assertEquals(bidTeamStageDue(bid({ floor_bps: 1999 }), T0 + 1_199_700), 1);
});

Deno.test("message: the bid's own numbers, the place's name, no amount in data", () => {
  const b = bid();
  const first = bidTeamMessage(1, b, "Casa Probe", "p1", T0, "en");
  assertEquals(first.title, "Casa Probe");
  assertEquals(first.body, "New bid · 40 minutes to accept");
  const fixed = bid({ amount_cents: 200000, start_bps: 6000, floor_bps: 6000, decay_bps_per_min: 0, expires_at: new Date(T0 + 10 * MIN).toISOString() });
  assertEquals(bidTeamMessage(1, fixed, "Casa Probe", "p1", T0, "en").body, "New bid · 10 minutes to accept");
  assertEquals(first.data, { kind: "bid_team", place_id: "p1", bid_id: b.id });
  assertEquals(bidTeamMessage(2, b, "Casa Probe", "p1", T0 + 20 * MIN, "en").body, "Bid now at 60% · MX$1,600 credit");
  assertEquals(bidTeamMessage(3, b, null, "p1", T0 + 35 * MIN, "en").body, "Last 5 minutes: MX$1,000 at 30%");
  assertEquals(bidTeamMessage(3, b, null, "p1", T0 + 30 * MIN, "en").title, "Mesita");
  assertEquals(bidTeamMessage(1, bid({ amount_cents: 20000 }), "X", "p1", T0, "es-MX").body, "Nueva oferta · 40 minutos para aceptar");
});

type Call = { rpc?: string; args?: Record<string, unknown>; table?: string };

/** A fake admin: tables answer fixed rows, rpcs answer from `rpcs`. */
function fakeAdmin(opts: { bid: TeamBid | (() => TeamBid); claim: boolean; flags?: Record<string, boolean>; staff?: string[] }) {
  const calls: Call[] = [];
  const tables: Record<string, () => unknown> = {
    wallet_bids: () => typeof opts.bid === "function" ? opts.bid() : opts.bid,
    place_members: () => [
      { consumer_id: "m1", role: "owner", notify: {} },
      { consumer_id: "m2", role: "owner", notify: { new_bid: false } },
      { consumer_id: "m3", role: "viewer", notify: {} },
    ],
    super_admins: () => (opts.staff ?? []).map((user_id) => ({ user_id })),
    consumer_push_tokens: () => [{ consumer_id: "m1", token: "ExponentPushToken[m1]", locale: "en" }],
    consumers: () => [{ id: "m1", locale: null }],
    places: () => ({ id: "p1", name: "Casa Probe" }),
    app_config: () => ({ feature_flags: opts.flags ?? { bids: true }, notifications_config: {} }),
    wallet_bid_team_pushes: () => [],
  };
  const builder = (table: string) => {
    const q: Record<string, unknown> = {};
    const chain = () => q;
    for (const m of ["select", "eq", "is", "in", "order", "limit", "gte", "delete", "update"]) q[m] = chain;
    const rows = () => {
      const v = tables[table]?.();
      return Array.isArray(v) ? v : v ? [v] : [];
    };
    q.maybeSingle = () => Promise.resolve({ data: rows()[0] ?? null, error: null });
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok);
    calls.push({ table });
    return q;
  };
  const admin = {
    from: builder,
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ rpc: name, args });
      if (name === "wallet_bid_team_push_claim") return Promise.resolve({ data: opts.claim, error: null });
      if (name === "wallet_bid_team_pushes_due") {
        return Promise.resolve({ data: [{ bid_id: "b1", place_id: "p1", stage: 1 }], error: null });
      }
      return Promise.resolve({ data: true, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

function expo() {
  const sent: unknown[] = [];
  const post: Post = (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [{ status: "ok" }] }) });
  };
  return { sent, post };
}

const ROW = { bid_id: "b1", place_id: "p1", stage: 1 as const };

Deno.test("no claim, no push", async () => {
  const { admin, calls } = fakeAdmin({ bid: bid(), claim: false });
  const { sent, post } = expo();
  assertEquals(await pushBidStage(admin, ROW, { languages: false, post, now: () => T0 }), "skipped");
  assertEquals(sent.length, 0);
  assertEquals(calls.some((c) => c.rpc === "wallet_bid_team_push_done"), false);
});

Deno.test("claimed: one push to the member with New bid on, written sent", async () => {
  const { admin, calls } = fakeAdmin({ bid: bid(), claim: true });
  const { sent, post } = expo();
  assertEquals(await pushBidStage(admin, ROW, { languages: false, post, now: () => T0 }), "sent");
  assertEquals(sent.length, 1);
  const msgs = sent[0] as { to: string; body: string; data: Record<string, string> }[];
  assertEquals(msgs.map((m) => m.to), ["ExponentPushToken[m1]"]);
  assertEquals(msgs[0].body, "New bid · 40 minutes to accept");
  assertEquals(calls.find((c) => c.rpc === "wallet_bid_team_push_done")?.args?.p_outcome, "sent");
});

Deno.test("the bidder on the place's team is not pushed about their own bid", async () => {
  const { admin } = fakeAdmin({ bid: bid({ consumer_id: "m1" }), claim: true });
  const { sent, post } = expo();
  assertEquals(await pushBidStage(admin, ROW, { languages: false, post, now: () => T0 }), "no_device");
  assertEquals(sent.length, 0);
});

Deno.test("a bid accepted between the claim and the send gets nothing", async () => {
  let reads = 0;
  const { admin, calls } = fakeAdmin({ bid: () => (++reads === 1 ? bid() : bid({ status: "accepting" })), claim: true });
  const { sent, post } = expo();
  assertEquals(await pushBidStage(admin, ROW, { languages: false, post, now: () => T0 }), "skipped");
  assertEquals(sent.length, 0);
  assertEquals(calls.find((c) => c.rpc === "wallet_bid_team_push_done")?.args?.p_outcome, "released");
});

Deno.test("flag off: due 0, no due list read", async () => {
  const { admin, calls } = fakeAdmin({ bid: bid(), claim: true, flags: { bids: false } });
  const report = await runBidPushes(admin, { livemode: false, post: expo().post, now: () => T0 });
  assertEquals(report.due, 0);
  assertEquals(calls.some((c) => c.rpc === "wallet_bid_team_pushes_due"), false);
});

Deno.test("flag on: the due row is sent once", async () => {
  const { admin } = fakeAdmin({ bid: bid(), claim: true });
  const { sent, post } = expo();
  const report = await runBidPushes(admin, { livemode: false, post, now: () => T0 });
  assertEquals({ due: report.due, sent: report.sent, errors: report.errors }, { due: 1, sent: 1, errors: [] });
  assertEquals(sent.length, 1);
});

// MESITA-6771, MESITA-6944 (auth): only a seat that can accept hears a bid.
// A viewer would open the app and hit 403 viewer_only.
Deno.test("recipients: the owner and editors with New bid on; never a viewer, the switched-off seat or the bidder", () => {
  const rows = [
    { consumer_id: "owner", role: "owner", notify: {} },
    { consumer_id: "editor", role: "editor", notify: {} },
    { consumer_id: "viewer", role: "viewer", notify: {} },
    { consumer_id: "quiet", role: "owner", notify: { new_bid: false } },
    { consumer_id: "bidder", role: "owner", notify: {} },
    { consumer_id: null, role: "owner", notify: {} },
  ];
  assertEquals(bidRecipientsFrom(rows, new Set(), "bidder"), ["owner", "editor"]);
});

Deno.test("recipients: Mesita staff on a viewer seat can accept, so it hears the bid", () => {
  const rows = [{ consumer_id: "staff", role: "viewer", notify: {} }, { consumer_id: "viewer", role: "viewer", notify: {} }];
  assertEquals(bidRecipientsFrom(rows, new Set(["staff"]), null), ["staff"]);
  assertEquals(bidRecipientsFrom([{ consumer_id: "staff", role: "viewer", notify: { new_bid: false } }], new Set(["staff"]), null), []);
});

Deno.test("teamRecipients reads the seats and leaves out a viewer who is not staff", async () => {
  assertEquals(await teamRecipients(fakeAdmin({ bid: bid(), claim: true }).admin, "p1", null), ["m1"]);
  assertEquals(await teamRecipients(fakeAdmin({ bid: bid(), claim: true, staff: ["m3"] }).admin, "p1", null), ["m1", "m3"]);
});
