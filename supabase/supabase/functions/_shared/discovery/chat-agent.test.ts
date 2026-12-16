// The Chat Agent (MESITA-2339): intent in, pipelines out, never a source.
import { assertEquals } from "jsr:@std/assert@1";
import {
  type ChatIntent,
  type ChatPipelines,
  type ChatPlace,
  NO_INTENT,
  parseChatIntent,
  planChatTurn,
  runChatAgent,
} from "./chat-agent.ts";

const place = (id: string, why: ChatPlace["why"], over: Partial<ChatPlace> = {}): ChatPlace => ({
  id,
  slug: id,
  name: id.toUpperCase(),
  address: "Centro",
  familyKeys: ["drinks"],
  rating: 4.6,
  reviewCount: 300,
  about: null,
  distanceKm: null,
  why,
  ...over,
});

function pipelines(over: Partial<ChatPipelines> = {}) {
  const calls: string[] = [];
  const p: ChatPipelines = {
    name: (n) => (calls.push(`name:${n}`), Promise.resolve([place("named", "name")])),
    area: (f) => (calls.push(`area:${f.join(",")}`), Promise.resolve([place("near", "area")])),
    deep: (t) => (calls.push(`deep:${t}`), Promise.resolve([place("fits", "deep")])),
    hasAnchor: true,
    ...over,
  };
  return { p, calls };
}

const intent = (over: Partial<ChatIntent>): ChatIntent => ({ ...NO_INTENT, ...over });

Deno.test("parseChatIntent keeps known families, trims text, and drops everything else", () => {
  assertEquals(
    parseChatIntent({ placeName: "  Strana ", families: ["drinks", "bogus", "drinks"], nearby: true, qualitative: "x" }),
    { placeName: "Strana", families: ["drinks"], nearby: true, qualitative: null },
  );
  assertEquals(parseChatIntent(null), NO_INTENT);
  assertEquals(parseChatIntent("nope"), NO_INTENT);
  assertEquals(parseChatIntent({ nearby: "yes" }).nearby, false);
});

Deno.test("plan: a name runs Name, families or near-me run Area, a quality runs Deep", () => {
  assertEquals(planChatTurn(intent({ placeName: "Strana" }), true), ["name"]);
  assertEquals(planChatTurn(intent({ families: ["tacos"] }), false), ["area"]);
  assertEquals(planChatTurn(intent({ nearby: true }), true), ["area"]);
  assertEquals(planChatTurn(intent({ qualitative: "quiet, first date" }), true), ["deep"]);
  assertEquals(
    planChatTurn(intent({ placeName: "Strana", families: ["drinks"], qualitative: "rooftop" }), true),
    ["name", "area", "deep"],
  );
});

Deno.test("plan: near-me without a location cannot run Area, so Deep answers", () => {
  assertEquals(planChatTurn(intent({ nearby: true }), false), ["deep"]);
  assertEquals(planChatTurn(NO_INTENT, true), ["deep"]);
});

Deno.test("the agent calls exactly the planned pipelines with the intent's arguments", async () => {
  const { p, calls } = pipelines();
  const out = await runChatAgent(
    "un bar tranquilo cerca, tipo Strana",
    intent({ placeName: "Strana", families: ["drinks"], qualitative: "tranquilo" }),
    p,
    12,
  );
  // Deep embeds the whole message, so the kind of place shapes its meaning.
  assertEquals(calls.sort(), ["area:drinks", "deep:un bar tranquilo cerca, tipo Strana", "name:Strana"]);
  assertEquals(out.invoked, ["name", "area", "deep"]);
  assertEquals(out.places.map((x) => x.id), ["named", "near", "fits"]);
});

Deno.test("Deep gets the guest's message when the intent carries no quality", async () => {
  const { p, calls } = pipelines();
  await runChatAgent("algo rico", NO_INTENT, p, 12);
  assertEquals(calls, ["deep:algo rico"]);
});

Deno.test("dedupe keeps the first pipeline's copy; a failing pipeline contributes nothing", async () => {
  const { p } = pipelines({
    name: () => Promise.resolve([place("same", "name")]),
    area: () => Promise.reject(new Error("down")),
    deep: () => Promise.resolve([place("same", "deep"), place("other", "deep")]),
  });
  const out = await runChatAgent(
    "q",
    intent({ placeName: "Same", families: ["drinks"], qualitative: "cozy" }),
    p,
    12,
  );
  assertEquals(out.places.map((x) => `${x.id}:${x.why}`), ["same:name", "other:deep"]);
});

Deno.test("at most the operator's Places handed to Chat reach the model", async () => {
  const many = Array.from({ length: 30 }, (_, i) => place(`p${i}`, "deep"));
  const { p } = pipelines({ deep: () => Promise.resolve(many) });
  const out = await runChatAgent("q", NO_INTENT, p, 5);
  assertEquals(out.places.length, 5);
});

Deno.test("the merge is round-robin, so the last pipeline is never the one cut", async () => {
  const three = (why: ChatPlace["why"]) => [1, 2, 3].map((i) => place(`${why}${i}`, why));
  const { p } = pipelines({
    name: () => Promise.resolve(three("name")),
    area: () => Promise.resolve(three("area")),
    deep: () => Promise.resolve(three("deep")),
  });
  const out = await runChatAgent(
    "q",
    intent({ placeName: "x", families: ["drinks"], qualitative: "y" }),
    p,
    3,
  );
  assertEquals(out.places.map((x) => x.id), ["name1", "area1", "deep1"]);
});

Deno.test("Deep obeys the Family gate when the guest asked for a kind of place", async () => {
  const { p } = pipelines({
    area: () => Promise.resolve([]),
    deep: () => Promise.resolve([place("cafe", "deep", { familyKeys: ["coffee"] }), place("roll", "deep", { familyKeys: ["sushi"] })]),
  });
  const out = await runChatAgent("sushi barato", intent({ families: ["sushi"], qualitative: "barato" }), p, 12);
  assertEquals(out.places.map((x) => x.id), ["roll"]);
});

Deno.test("a kept copy borrows the About a later pipeline's copy carries", async () => {
  const { p } = pipelines({
    name: () => Promise.resolve([place("same", "name", { about: null })]),
    deep: () => Promise.resolve([place("same", "deep", { about: "Live jazz." })]),
  });
  const out = await runChatAgent("q", intent({ placeName: "Same", qualitative: "jazz" }), p, 12);
  assertEquals(out.places.length, 1);
  assertEquals([out.places[0].why, out.places[0].about], ["name", "Live jazz."]);
});

Deno.test("the Chat Agent module holds no database client and calls no source", async () => {
  const src = await Deno.readTextFile(new URL("./chat-agent.ts", import.meta.url));
  for (const banned of ["adminClient", ".from(", "searchNearbyPlaces", "fetchTextSearch", "fetchAutocomplete", "embedSingle"]) {
    assertEquals(src.includes(banned), false, banned);
  }
});
