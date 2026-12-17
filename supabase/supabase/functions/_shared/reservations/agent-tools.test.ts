// _shared/reservations/agent-tools.test.ts
//
// The inbound line serves a place calling from its saved number (MESITA-7159)
// and a guest calling from their account's verified number (MESITA-7188), and
// nobody else: the tool result, not the LLM, routes, and any other
// number reaches no tool that reads or writes a table. Plus the line helpers:
// lineEndingPattern, lineName, and dialable.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { dialable } from "../integrations/elevenlabs/elevenlabs.ts";
import {
  lineEndingPattern,
  lineName,
  placeOwnsTicket,
} from "./agent-tools.ts";

Deno.test("inbound: only a place's saved number or a guest's verified number reaches a table; any other number only books", async () => {
  const { A3 } = await import("./reservationist/a3.ts");
  const wf = A3.workflow((n) => `tool_${n}`);
  const toolOf = (id: string) => (wf.nodes[id].tools as Array<{ tool_id: string }>)[0].tool_id;
  const next = (src: string, ok: boolean) =>
    Object.values(wf.edges).find((e) =>
      e.source === src && (e.forward_condition as { type: string; successful?: boolean }).type === "result" &&
      (e.forward_condition as { successful?: boolean }).successful === ok
    )?.target as string;
  // MESITA-6305: the daily cap is taken first; its success leads on.
  const take = Object.values(wf.edges).find((e) => e.source === "start_node")!.target as string;
  assertEquals(toolOf(take), "tool_inbound_call_take");
  const identify = next(take, true);
  assertEquals(toolOf(identify), "tool_inbound_identify_place");
  assertEquals(next(identify, true), "triage_place");
  // MESITA-7188: a number that is no place's is looked up among the guests.
  const guest = next(identify, false);
  assertEquals(toolOf(guest), "tool_line_identify_guest");
  assertEquals(next(guest, true), "triage_guest");
  assertEquals(next(guest, false), "unknown");
  // The unknown step, the only way out of a failed check, ends or asks for a
  // new table (MESITA-7191: "Let anyone book"); it holds no tool itself.
  assertEquals(Object.values(wf.edges).filter((e) => e.source === "unknown").map((e) => e.target).sort(), ["end_node", "guest_find_place"]);
  const cfg = wf.nodes.unknown.conversation_config as { agent: { prompt: { tool_ids: string[] } } };
  assertEquals(cfg.agent.prompt.tool_ids, []);
});

// ── Spoofing (MESITA-3973) ──────────────────────────────────────────────────

Deno.test("spoof: a place's number touches only that place's tickets", () => {
  const granCentral = { phone: "+525533334444", reservation_target: "+525566667777" };
  assert(placeOwnsTicket(granCentral, "+525533334444"), "its Google line");
  assert(placeOwnsTicket(granCentral, "5566667777"), "its Reservations line");
  assert(!placeOwnsTicket(granCentral, "+525500001111"), "another restaurant's number is refused");
  assert(!placeOwnsTicket(granCentral, undefined), "no caller id is refused");
  assert(!placeOwnsTicket({ phone: null, reservation_target: null }, "+525533334444"));
  assert(!placeOwnsTicket(null, "+525533334444"));
});

// MESITA-4143: every live place phone is Google's spaced format, and the old
// `ilike %<10 digits>%` matched none of them, so no place calling Mesita was
// recognised. The pattern runs in Postgres (`~`); JS RegExp reads it the same.
Deno.test("lineEndingPattern: a place's spaced, dashed or bare number is its line; another number is not", () => {
  const re = new RegExp(lineEndingPattern("8183356200"));
  for (const stored of ["+52 81 8335 6200", "+52 1 81 8335 6200", "81-8335-6200", "(81) 8335 6200", "+528183356200"]) {
    assert(re.test(stored), stored);
  }
  for (const other of ["+52 81 8335 6201", "+52 81 8335 6200 ext 2", "+52 18 8335 6200"]) {
    assert(!re.test(other), other);
  }
  assert(!/[,()]/.test(lineEndingPattern("8183356200")), "nothing PostgREST's or() would split on");
});

Deno.test("lineName: one place by its name; a shared desk names every place", () => {
  assertEquals(lineName([{ name: "Ijen" }]), "Ijen");
  assertEquals(lineName([{ name: "Ijen" }, { name: "Kaum Bali" }]), "Ijen y Kaum Bali");
  assertEquals(lineName([{ name: "A" }, { name: "B" }, { name: "C" }]), "A, B y C");
  assertEquals(lineName([]), "(sin nombre)");
});

Deno.test("dialable: the dialler gets + and digits only", () => {
  assertEquals(dialable("+52 81 8335 6200"), "+528183356200");
  assertEquals(dialable(" +1 (628) 296-0710 "), "+16282960710");
  // A guest's phone from Supabase Auth: bare international digits (MESITA-4149).
  assertEquals(dialable("5215512345678"), "+5215512345678");
  assertEquals(dialable("528183356200"), "+528183356200");
  assertEquals(dialable("5512345678"), "+525512345678");
  assertEquals(dialable(""), "");
});
