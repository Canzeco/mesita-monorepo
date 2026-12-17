// _shared/reservations/reservationist/index.test.ts
//
// The graphs and knowledge docs are pushed LIVE to ElevenLabs by
// internal-reservationist-sync. A dangling edge is a broken phone
// agent no build catches, and a wrong fact is said out loud on a call — so
// this pins the wiring and the facts the money and naming rules depend on.

import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { FLEET, fleetWorkflows, GUARDRAILS, guardrailsDrift, knowledgeFor, TOOL_NAMES } from "./index.ts";

const ids = () => new Map(TOOL_NAMES.map((n) => [n, `tool_${n}`]));

Deno.test("fleetWorkflows: one graph per agent, every edge wired to real nodes", () => {
  const wfs = fleetWorkflows(ids());
  assertEquals(Object.keys(wfs).sort(), FLEET.map((a) => a.key).sort());
  for (const [key, wf] of Object.entries(wfs)) {
    assert(wf.nodes.start_node, `${key}: no start_node`);
    assert(wf.nodes.end_node, `${key}: no end_node`);
    for (const [id, e] of Object.entries(wf.edges)) {
      assert(wf.nodes[e.source as string], `${key}.${id}: source ${e.source} missing`);
      assert(wf.nodes[e.target as string], `${key}.${id}: target ${e.target} missing`);
    }
    for (const [id, n] of Object.entries(wf.nodes)) {
      for (const eid of (n.edge_order as string[] | undefined) ?? []) {
        assert(wf.edges[eid], `${key}.${id}: edge_order names missing edge ${eid}`);
        assertEquals(wf.edges[eid].source, id, `${key}.${id}: edge_order edge ${eid} leaves elsewhere`);
      }
    }
  }
});

Deno.test("fleetWorkflows: each agent's tool nodes use only its own tools, and every tool is used", () => {
  const wfs = fleetWorkflows(ids());
  const used = new Set<string>();
  for (const agent of FLEET) {
    const own = new Set(agent.toolNames.map((n) => `tool_${n}`));
    for (const n of Object.values(wfs[agent.key].nodes)) {
      if (n.type !== "tool") continue;
      for (const t of n.tools as Array<{ tool_id: string }>) {
        assert(own.has(t.tool_id), `${agent.key}: tool node uses ${t.tool_id}, not in its toolNames`);
        used.add(t.tool_id);
      }
    }
  }
  assertEquals([...used].sort(), TOOL_NAMES.map((n) => `tool_${n}`).sort());
});

Deno.test("fleetWorkflows: a missing workspace tool refuses to build", () => {
  const m = ids();
  m.delete("a4_find_reservation");
  assertThrows(() => fleetWorkflows(m), Error, "workspace missing tool a4_find_reservation");
});

Deno.test("knowledgeFor: the money facts, the typed name and the switch; never 'ticket' or 'nunca toca el dinero'", () => {
  for (const agent of FLEET) {
    const kb = knowledgeFor(agent);
    for (
      const line of [
        "Mesita sí maneja dinero",
        "- Créditos: saldo que el comensal tiene en un lugar",
        "Comprar créditos",
        "el mesero lo escanea",
        "personas (de 1 a 10), nombre y apellido",
        "La mesa queda a nombre del nombre y apellido escritos en la reservación",
        "interruptor de Reservaciones",
        "si el dueño no puso uno, al número de Google",
        "Nunca des el teléfono del comensal",
      ]
    ) assert(kb.includes(line), `${agent.key}: knowledge lacks «${line}»`);
    assert(kb.includes(agent.roleLines[0]), `${agent.key}: knowledge lacks its role`);
    assert(!/ticket/i.test(kb), `${agent.key}: knowledge says "ticket"`);
    assert(!/nunca toca el dinero/i.test(kb), `${agent.key}: knowledge says Mesita never touches money`);
    // Retired money products (docs/vocabulary/banned.md; MESITA-5464, MESITA-6212, MESITA-6524).
    assert(
      !/App Payments|App Prepayments|House Credits|cr[eé]ditos de la casa|c[oó]digo que le da el mesero|cashback|Welcome/i.test(kb),
      `${agent.key}: knowledge names a retired money product`,
    );
  }
});

Deno.test("prompts: no agent speaks of tickets or gives the guest's phone", () => {
  const wfs = fleetWorkflows(ids());
  for (const agent of FLEET) {
    const spoken = [agent.prompt, agent.firstMessage, JSON.stringify(wfs[agent.key])].join("\n");
    assert(!/ticket/i.test(spoken), `${agent.key}: says "ticket"`);
    assert(!spoken.includes("{{guest_phone}}"), `${agent.key}: hands out the guest's phone`);
  }
});

Deno.test("fleetWorkflows: no unconditional way back into a tool node (MESITA-4029)", () => {
  // Going back along an edge whose source is a tool node re-runs that
  // webhook. Always open, the model can take it on every turn: a3's place
  // search re-ran ~20 times in 60s and the call never spoke again.
  for (const [key, wf] of Object.entries(fleetWorkflows(ids()))) {
    for (const [id, e] of Object.entries(wf.edges)) {
      if (wf.nodes[e.source as string].type !== "tool" || !e.backward_condition) continue;
      const back = e.backward_condition as { type: string };
      assert(back.type !== "unconditional", `${key}.${id}: unconditional way back into tool node ${e.source}`);
    }
  }
});

Deno.test("a3 place lane: a found table is cancelled only on a yes after the read-back; two searches at most (MESITA-4079)", () => {
  // A cancel before the place answers the read-back loses another guest's
  // table when the answer is "no, esa no" (data loss), and a third search
  // keeps a place on the line asking the same thing.
  const wf = fleetWorkflows(ids()).a3;
  // MESITA-4120: an LLM condition alone was judged on a3's own turn, so every
  // way into a write tool leaves a node that waits for the place to speak.
  const intoWrite = Object.entries(wf.edges).filter(([, e]) =>
    e.target === "place_do_cancel" || e.target === "place_do_change"
  );
  assert(intoWrite.length > 0);
  for (const [id, e] of intoWrite) {
    const fwd = e.forward_condition as { type: string };
    assertEquals(fwd.type, "llm", `a3.${id}: the write is not gated by the place's answer`);
    const from = wf.nodes[e.source as string];
    assertEquals(from.entry_behavior, "wait_for_user", `a3.${id}: leaves ${e.source}, which speaks before the place answers`);
  }
  const finds = Object.entries(wf.nodes).filter(([, n]) =>
    n.type === "tool" && (n.tools as Array<{ tool_id: string }>)[0].tool_id === "tool_a4_find_reservation"
  ).map(([id]) => id);
  assertEquals(finds.sort(), ["place_find", "place_find_again"]);
  const reachesFind = (from: string) =>
    Object.values(wf.edges).some((e) =>
      (e.source === from && finds.includes(e.target as string)) ||
      (e.target === from && finds.includes(e.source as string) && e.backward_condition)
    );
  assert(!reachesFind("place_found_again"), "a3: the second search's node can search a third time");
  assert(!reachesFind("place_answer_again"), "a3: the second search's answer can search a third time");
});

Deno.test("guardrailsDrift: the pushed guardrails read back clean; a console switch-off or a missing rule shows", () => {
  // ElevenLabs echoes the config with its own defaults filled in.
  const live = structuredClone(GUARDRAILS);
  (live.content.config as Record<string, Record<string, unknown>>).profanity.threshold = 0.3;
  (live.custom.config.configs[0] as Record<string, unknown>).model = "gemini-3.1-flash-lite";
  assertEquals(guardrailsDrift(live), []);

  live.focus.is_enabled = false;
  live.content.config.sexual.is_enabled = false;
  live.custom.config.configs.pop();
  assertEquals(guardrailsDrift(live), [
    "focus off",
    "content.sexual off",
    'custom "mesita · never agrees to a payment for a table" missing',
  ]);
  assert(guardrailsDrift(null).length > 0);
});

Deno.test("GUARDRAILS: every retry runs blocking (ElevenLabs refuses retry in streaming, MESITA-4148)", () => {
  const withTrigger = [GUARDRAILS.content, ...GUARDRAILS.custom.config.configs] as Array<
    { execution_mode?: string; trigger_action: { type: string } }
  >;
  for (const g of withTrigger) {
    if (g.trigger_action.type === "retry") assertEquals(g.execution_mode, "blocking");
  }
});

Deno.test("a3: every inbound call takes the daily cap first, and a refused call can only say its line and end (MESITA-6305)", () => {
  const wf = fleetWorkflows(ids()).a3;
  const out = (src: string) => Object.values(wf.edges).filter((e) => e.source === src);
  // The start goes nowhere but the take.
  assertEquals(out("start_node").map((e) => e.target), ["call_take"]);
  assertEquals((wf.nodes.call_take.tools as Array<{ tool_id: string }>).map((t) => t.tool_id), ["tool_inbound_call_take"]);
  // The take's success is the only way into the identify steps.
  const take = out("call_take");
  assertEquals(take.map((e) => [e.target, (e.forward_condition as { successful?: boolean }).successful]).sort(), [
    ["capped", false],
    ["identify_place", true],
  ]);
  const intoIdentify = Object.values(wf.edges).filter((e) => e.target === "identify_place");
  assertEquals(intoIdentify.map((e) => e.source), ["call_take"]);
  // The capped step calls no tool, says the fixed line, and only ends.
  assertEquals(wf.nodes.capped.type, "override_agent");
  const cfg = wf.nodes.capped.conversation_config as { agent: { prompt: { tool_ids: string[] } } };
  assertEquals(cfg.agent.prompt.tool_ids, []);
  assert(String(wf.nodes.capped.additional_prompt).includes("Por hoy ya no puedo atender más llamadas"));
  assertEquals(out("capped").map((e) => e.target), ["end_node"]);
  assert(!Object.values(wf.edges).some((e) => e.target === "capped" && e.source !== "call_take"));
});

Deno.test("a3 guest lane (MESITA-7188): a booking or a cancel fires only on the guest's answer, and two place searches at most", () => {
  // A booking rings a place on a paid call; a cancel drops a guest's table.
  // Both must wait for the guest's yes to a read-back, as the place lane does.
  const wf = fleetWorkflows(ids()).a3;
  const intoWrite = Object.entries(wf.edges).filter(([, e]) => e.target === "guest_book" || e.target === "guest_do_cancel");
  assert(intoWrite.length > 0);
  for (const [id, e] of intoWrite) {
    assertEquals((e.forward_condition as { type: string }).type, "llm", `a3.${id}: the write is not gated by the guest's answer`);
    assertEquals(wf.nodes[e.source as string].entry_behavior, "wait_for_user", `a3.${id}: leaves ${e.source}, which speaks first`);
  }
  // MESITA-7191: an unproved number may only book. From its step nothing
  // reads or cancels a table, in any number of hops.
  const reached = new Set(["unknown"]);
  for (const at of reached) for (const e of Object.values(wf.edges)) if (e.source === at) reached.add(e.target as string);
  for (const id of ["triage_guest", "guest_upcoming", "guest_cancel_answer", "guest_do_cancel", "triage_place"]) {
    assert(!reached.has(id), `a3: a caller with no account reaches ${id}`);
  }
  assert(reached.has("guest_book"), "a3: a caller with no account cannot book");
  // The guest lane is reached only from a guest's verified number.
  assertEquals(Object.values(wf.edges).filter((e) => e.target === "triage_guest").map((e) => e.source), ["identify_guest"]);
  assertEquals(Object.values(wf.edges).filter((e) => e.target === "identify_guest").map((e) => e.source), ["identify_place"]);
  const finds = Object.entries(wf.nodes).filter(([, n]) =>
    n.type === "tool" && (n.tools as Array<{ tool_id: string }>)[0].tool_id === "tool_line_find_place"
  ).map(([id]) => id);
  assertEquals(finds.sort(), ["guest_find_again", "guest_find_place"]);
  for (const last of ["guest_offer_again", "guest_book_answer_again"]) {
    assert(!Object.values(wf.edges).some((e) => e.source === last && finds.includes(e.target as string)), `a3: ${last} can search a third time`);
  }
});
