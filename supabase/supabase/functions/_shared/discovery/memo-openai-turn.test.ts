import { assertEquals } from "jsr:@std/assert@1";
import {
  CONTEXT_CHAR_BUDGET,
  TURN_CONTENT_MAX,
  buildChatMessages,
  completeChatTurn,
  sanitizeChatHistory,
  TOOL_ROUNDS_MAX,
} from "./memo-openai-turn.ts";

Deno.test("sanitizeChatHistory: drops garbage, keeps user/assistant text", () => {
  assertEquals(sanitizeChatHistory(null), []);
  assertEquals(sanitizeChatHistory("x"), []);
  assertEquals(
    sanitizeChatHistory([
      { role: "system", content: "nope" },
      { role: "user", content: "  hola  " },
      { role: "assistant", content: "" },
      { role: "assistant", content: "hi" },
      { role: "tool", content: "skip" },
    ]),
    [
      { role: "user", content: "hola" },
      { role: "assistant", content: "hi" },
    ],
  );
});

Deno.test("sanitizeChatHistory: keeps a long thread; fuse drops oldest by chars", () => {
  const many = Array.from({ length: 80 }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content: `t${i}`,
  }));
  const kept = sanitizeChatHistory(many);
  assertEquals(kept.length, 80);
  assertEquals(kept[0]?.content, "t0");
  assertEquals(kept[79]?.content, "t79");

  const long = "x".repeat(TURN_CONTENT_MAX + 50);
  assertEquals(
    sanitizeChatHistory([{ role: "user", content: long }])[0]?.content.length,
    TURN_CONTENT_MAX,
  );

  const chunk = "y".repeat(TURN_CONTENT_MAX);
  const overflow = sanitizeChatHistory([
    { role: "user", content: chunk },
    { role: "assistant", content: chunk },
    { role: "user", content: chunk },
    { role: "assistant", content: chunk },
    { role: "user", content: chunk },
  ]);
  const keptChars = overflow.reduce((n, t) => n + t.content.length, 0);
  assertEquals(keptChars <= CONTEXT_CHAR_BUDGET, true);
  assertEquals(overflow.length < 5, true);
  assertEquals(overflow[overflow.length - 1]?.content.length, TURN_CONTENT_MAX);
});

Deno.test("buildChatMessages: system + full history + latest user, every turn", () => {
  const messages = buildChatMessages("You are Memo.", [
    { role: "assistant", content: "Hola" },
    { role: "user", content: "tacos" },
    { role: "assistant", content: "¿dónde?" },
  ], "centro");
  assertEquals(messages, [
    { role: "system", content: "You are Memo." },
    { role: "assistant", content: "Hola" },
    { role: "user", content: "tacos" },
    { role: "assistant", content: "¿dónde?" },
    { role: "user", content: "centro" },
  ]);
});

Deno.test("a model that only ever asks for tools is stopped", async () => {
  const bodies: { tool_choice: string; messages: { role: string; content: unknown }[] }[] = [];
  const fetchImpl = ((_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Promise.resolve(Response.json({
      choices: [{ message: { content: null, tool_calls: [{ id: "c", type: "function", function: { name: "t", arguments: "{bad" } }] } }],
    }));
  }) as typeof fetch;
  let ran = 0;
  const answer = await completeChatTurn({
    openaiKey: "k",
    model: "gpt-6-luna",
    system: "s",
    history: [],
    query: "q",
    tools: [{ name: "t", description: "t", parameters: {} }],
    runTool: () => Promise.resolve({ n: ++ran }),
    fetchImpl,
  });
  assertEquals(answer, null);
  assertEquals(ran, TOOL_ROUNDS_MAX);
  assertEquals(bodies.length, TOOL_ROUNDS_MAX + 1);
  assertEquals(bodies.at(-1)?.tool_choice, "none");
  assertEquals(bodies[1].messages.at(-1), { role: "tool", tool_call_id: "c", content: '{"n":1}' } as never);
});
