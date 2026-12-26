import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { writeDoorProfile } from "./create-door-profile.ts";

// The place is already saved (and may be paid for) when the door runs: a door
// that throws would strand it `building`, with no build and an error answer.
Deno.test("a failure inside the door step never fails the create", async () => {
  const admin = new Proxy({}, {
    get() {
      throw new Error("database down");
    },
  }) as unknown as SupabaseClient;
  const key = Deno.env.get("OPENAI_KEY");
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const logged: string[] = [];
  let calls = 0;
  globalThis.fetch = () => {
    calls++;
    return Promise.reject(new Error("no network in tests"));
  };
  console.error = (...args: unknown[]) => void logged.push(String(args[0]));
  try {
    for (const openaiKey of ["test-key", null]) {
      if (openaiKey) Deno.env.set("OPENAI_KEY", openaiKey);
      else Deno.env.delete("OPENAI_KEY");
      await writeDoorProfile(admin, {
        placeId: "00000000-0000-4000-8000-000000000000",
        name: "Test",
        place: {},
        googleTypes: ["restaurant"],
        editorialSummary: null,
        reservationEvidence: { googleReservable: null, bookingUrl: null },
        callerName: "test",
      });
    }
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    if (key === undefined) Deno.env.delete("OPENAI_KEY");
    else Deno.env.set("OPENAI_KEY", key);
  }
  assertEquals(logged.filter((l) => l === "[test/on-create] door:").length, 2);
  assertEquals(calls, 0);
});
