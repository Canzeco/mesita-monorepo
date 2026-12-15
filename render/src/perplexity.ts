// The one Perplexity Agent client the task uses: the Scout (step 2) and the
// Resolver (step 3) each pass their own instructions, message and schema.
// Any non-2xx, timeout or network failure is null, so a caller can tell "the
// agent did not answer" from "the agent answered null".

import { charge, PERPLEXITY_CALL_FALLBACK_USD, perplexityUsd } from "./cost.ts";
import { errorMessage } from "./run-log.ts";

const AGENT_URL = "https://api.perplexity.ai/v1/agent";
/** fast-search and pro-search answer in seconds. */
const AGENT_TIMEOUT_MS = 45_000;
/** deep-research and advanced-deep-research take minutes (MESITA-6260): cut
 *  at 45 s they timed out on every call, were billed, and found nothing. */
const DEEP_AGENT_TIMEOUT_MS = 300_000;

/** How long one Agent call may take on this preset. */
function agentTimeoutMs(preset: string): number {
  return preset.trim().toLowerCase().includes("deep-research") ? DEEP_AGENT_TIMEOUT_MS : AGENT_TIMEOUT_MS;
}

type FetchImpl = typeof fetch;

type AgentAnswer = { answer: Record<string, unknown> };

/** One Perplexity Agent call with a JSON-schema answer, charged to the current
 *  step. Null when the agent did not answer; an unreadable answer is `{}`. */
export async function callAgent(opts: {
  apiKey: string;
  input: string;
  instructions: string;
  preset: string;
  maxSteps: number;
  schema: Record<string, unknown>;
  tag: string;
  fetchImpl?: FetchImpl;
  timeoutMs?: number;
}): Promise<AgentAnswer | null> {
  const timeoutMs = opts.timeoutMs ?? agentTimeoutMs(opts.preset);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await (opts.fetchImpl ?? fetch)(AGENT_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        input: opts.input,
        preset: opts.preset,
        instructions: opts.instructions,
        max_steps: opts.maxSteps,
        response_format: { type: "json_schema", json_schema: { schema: opts.schema } },
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 200);
      console.error(`[${opts.tag}] perplexity ${res.status} ${body}`);
      return null;
    }
    const payload = await res.json();
    const cost = perplexityUsd(payload);
    charge("perplexity", cost.usd, `${opts.tag} ${opts.preset}${cost.reported ? "" : " (estimated)"}`);
    return agentResult(payload);
  } catch (err) {
    const why = ctrl.signal.aborted
      ? `timeout after ${timeoutMs}ms`
      : errorMessage(err).slice(0, 200);
    console.error(`[${opts.tag}] perplexity ${why}`);
    // A call that was sent and timed out was most likely still run, and billed.
    if (ctrl.signal.aborted) {
      charge("perplexity", PERPLEXITY_CALL_FALLBACK_USD, `${opts.tag} ${opts.preset} (timeout, estimated)`);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function agentResult(payload: unknown): AgentAnswer {
  const output = payload && typeof payload === "object"
    ? (payload as { output?: { type?: string; content?: { text?: string }[] }[] }).output
    : undefined;
  let text = "";
  for (const item of output ?? []) {
    if (item?.type !== "message" || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (typeof part?.text === "string") text += part.text;
    }
  }
  return { answer: parseJsonObject(text) ?? {} };
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  const tryParse = (value: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
    } catch {
      return null;
    }
  };
  return tryParse(trimmed) ?? (() => {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    return tryParse(trimmed.slice(start, end + 1));
  })();
}
