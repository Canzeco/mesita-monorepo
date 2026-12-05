// The guest's own ticket (MESITA-5921): a ticket booked in test mode is stored
// with is_test = true and is still its guest's, so the doors that answer it
// (confirm, cancel, update) find it; another guest still gets nothing.

import { assertEquals } from "jsr:@std/assert@1";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readOwnedTicket } from "./reservation-owned.ts";

const GUEST = "00000000-0000-4000-8000-00000000c592";
const OTHER = "00000000-0000-4000-8000-00000000c593";
const TICKET = "00000000-0000-4000-8000-00000000d592";

function stubbed(row: Record<string, unknown>) {
  const fetchStub = (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const req = new Request(input, init);
    if (req.url.includes("/rest/v1/reservations")) {
      return Promise.resolve(
        new Response(JSON.stringify(row), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    return Promise.resolve(new Response("unexpected", { status: 500 }));
  };
  return createClient("https://stub.supabase.co", "service-key-for-the-test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub as typeof fetch },
    // deno-lint-ignore no-explicit-any
  } as any) as SupabaseClient;
}

Deno.test("a test-mode ticket is found by its own guest and by no one else (MESITA-5921)", async () => {
  const admin = stubbed({ id: TICKET, consumer_id: GUEST, is_test: true });
  const own = await readOwnedTicket<{ id: string; consumer_id: string }>(
    admin,
    TICKET,
    GUEST,
    "id, consumer_id, is_test",
  );
  assertEquals(own, {
    row: { id: TICKET, consumer_id: GUEST, is_test: true } as never,
    error: null,
  });
  const other = await readOwnedTicket(
    admin,
    TICKET,
    OTHER,
    "id, consumer_id, is_test",
  );
  assertEquals(other, { row: null, error: null });
});
