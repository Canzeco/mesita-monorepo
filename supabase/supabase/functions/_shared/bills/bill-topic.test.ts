// The bill's Realtime topic (MESITA-5740): the two live doors answer
// `bill:<channel_key>` only while the flag bill_realtime is on and the bill
// runs. Off, over, or a failed read: null, and the screens run on their 5 s read.
//
// A real supabase-js client runs against a stub fetch, so the test sees the
// reads the doors make.

import { assertEquals } from "jsr:@std/assert@1";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { BILL_COLUMNS, type BillRow, liveBillTopic } from "./pay-bill.ts";
import { staffBillView } from "./pay-bill-view.ts";
import { billTopic } from "../core/realtime.ts";
import type { PayBillGrace } from "../wallet/money-config.ts";

const KEY = "0123456789abcdef0123456789abcdef";
const NOW = Date.parse("2027-01-26T12:00:00Z");

function stubbed(opts: { flags: unknown; key?: unknown; keyStatus?: number }) {
  const urls: string[] = [];
  const answer = (url: string): Response => {
    const ok = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.includes("/rest/v1/app_config")) return ok({ feature_flags: opts.flags });
    if (url.includes("/rest/v1/pay_bills")) {
      return opts.keyStatus ? ok({ message: "down" }, opts.keyStatus) : ok({ channel_key: opts.key ?? KEY });
    }
    return new Response("unexpected", { status: 500 });
  };
  const fetchStub = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new Request(input, init).url;
    urls.push(url);
    return Promise.resolve(answer(url));
  };
  const admin = createClient("https://stub.supabase.co", "service-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub as typeof fetch },
  }) as SupabaseClient;
  const keyReads = () => urls.filter((u) => u.includes("/rest/v1/pay_bills")).length;
  return { admin, keyReads };
}

function bill(over: Partial<BillRow> = {}): BillRow {
  return {
    id: "00000000-0000-4000-8000-000000005740",
    consumer_id: "00000000-0000-4000-8000-00000000a740",
    place_id: "00000000-0000-4000-8000-00000000b740",
    livemode: false,
    currency: "mxn",
    status: "sent",
    version: 1,
    bill_cents: 50000,
    tip_cents: 0,
    quote: null,
    expires_at: "2027-01-26T12:05:00Z",
    created_at: "2027-01-26T11:55:00Z",
    updated_at: "2027-01-26T11:59:00Z",
    received_version: null,
    took_cents: null,
    left_by: null,
    deadline_at: "2027-01-26T12:05:00Z",
    ended_by: null,
    not_mine: false,
    tender: null,
    credit_cents: null,
    cash_cents: null,
    card_cents: null,
    held_at: null,
    charging_at: null,
    paid_at: null,
    needs_review_at: null,
    ending_at: null,
    end_reason: null,
    ticket: null,
    ...over,
  };
}

Deno.test("billTopic names bill:<key> for a 128-bit hex key, and nothing else", () => {
  assertEquals(billTopic(KEY), `bill:${KEY}`);
  for (const bad of [null, undefined, "", KEY.toUpperCase(), KEY.slice(1), "00000000-0000-4000-8000-000000005740", 42]) {
    assertEquals(billTopic(bad), null, String(bad));
  }
});

Deno.test("with the flag off, missing or not the boolean true, no door answers a topic", async () => {
  for (const flags of [{}, { bill_realtime: false }, { bill_realtime: "true" }, { realtime: true }, null]) {
    const { admin, keyReads } = stubbed({ flags });
    assertEquals(await liveBillTopic(admin, bill(), NOW), null, JSON.stringify(flags));
    assertEquals(keyReads(), 0, "the key is not even read");
  }
});

Deno.test("with the flag on, a running bill answers its topic", async () => {
  for (const status of ["open", "sent", "declined", "accepted"] as const) {
    const { admin, keyReads } = stubbed({ flags: { bill_realtime: true } });
    assertEquals(await liveBillTopic(admin, bill({ status }), NOW), `bill:${KEY}`, status);
    assertEquals(keyReads(), 1);
  }
  const { admin } = stubbed({ flags: { bill_realtime: true } });
  assertEquals(await liveBillTopic(admin, bill({ status: "accepted", charging_at: "2027-01-26T11:59:30Z" }), NOW), `bill:${KEY}`, "confirming");
});

Deno.test("a bill that is over answers no topic, flag on or not", async () => {
  const over: Partial<BillRow>[] = [
    { status: "paid", paid_at: "2027-01-26T11:59:00Z" },
    { status: "cancelled", ended_by: "guest" },
    { status: "expired", ended_by: "timer" },
    { status: "sent", left_by: "waiter" },
    { status: "sent", deadline_at: "2027-01-26T11:59:59Z" },
  ];
  for (const o of over) {
    const { admin, keyReads } = stubbed({ flags: { bill_realtime: true } });
    assertEquals(await liveBillTopic(admin, bill(o), NOW), null, JSON.stringify(o));
    assertEquals(keyReads(), 0);
  }
});

Deno.test("a failed or odd key read answers null and never throws: the screens read every 5 s", async () => {
  const failed = stubbed({ flags: { bill_realtime: true }, keyStatus: 500 });
  assertEquals(await liveBillTopic(failed.admin, bill(), NOW), null);
  const odd = stubbed({ flags: { bill_realtime: true }, key: "not-a-key" });
  assertEquals(await liveBillTopic(odd.admin, bill(), NOW), null);
});

Deno.test("the waiter's view carries the topic it is given, null by default", () => {
  const grace: PayBillGrace = { guest_seconds: 60, waiter_seconds: 60 };
  assertEquals(staffBillView(bill(), NOW, grace).topic, null);
  assertEquals(staffBillView(bill(), NOW, grace, `bill:${KEY}`).topic, `bill:${KEY}`);
});

Deno.test("channel_key is never in the shared bill columns: no other read carries it", () => {
  assertEquals(BILL_COLUMNS.includes("channel_key"), false);
});
