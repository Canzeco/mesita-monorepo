// The enrichment workflow's log on Render, served by admin-logs-list
// (moved out of its folder, MESITA-5448).
//
// Pure readers decide which workflow and which lines the console shows; the
// fetch half (renderGet, findWorkflow) follows them. The Render key stays
// server-side; the console never calls Render itself.

import { json } from "../core/http.ts";
import { nonBlank } from "../core/input.ts";

export const ENRICHMENT_WORKFLOW = {
  name: "mesita-enrich",
  slug: "mesita-monorepo",
} as const;

export const LOG_LIMIT = 100;
export const LOG_WINDOW_MS = 24 * 60 * 60 * 1000;

export type WorkflowRow = {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
};

export type LogLine = {
  id: string;
  timestamp: string;
  message: string;
  level: string | null;
  task: string | null;
  taskRun: string | null;
};

type WorkflowPage = {
  rows: WorkflowRow[];
  nextCursor: string | null;
};

/** Bearer tokens, JWTs, vendor key shapes and key=value secrets never reach
 *  the console. */
export function redactLine(message: string): string {
  return message
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "[redacted]")
    .replace(/\b(?:rnd|whsec|rk|apify_api|sb_secret)_[A-Za-z0-9_-]+\b/g, "[redacted]")
    .replace(/\bsk[-_][A-Za-z0-9_-]+\b/g, "[redacted]")
    .replace(/\bAIza[A-Za-z0-9_-]+\b/g, "[redacted]")
    .replace(/\b([A-Za-z0-9_]*(?:key|token|secret))\s*([=:])\s*["']?[^\s"',;&]+["']?/gi, "$1$2[redacted]");
}

function asWorkflow(value: unknown): WorkflowRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = nonBlank(row.id);
  const ownerId = nonBlank(row.ownerId);
  if (!id || !ownerId) return null;
  return {
    id,
    name: nonBlank(row.name) ?? "",
    slug: nonBlank(row.slug) ?? "",
    ownerId,
  };
}

/** Render wraps each row as `{ workflow, cursor }`. A bare object is accepted too. */
export function readWorkflowPage(body: unknown): WorkflowPage {
  if (!Array.isArray(body) || body.length === 0) {
    return { rows: [], nextCursor: null };
  }
  const rows: WorkflowRow[] = [];
  let nextCursor: string | null = null;
  for (const item of body) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const workflow = asWorkflow(record.workflow ?? record);
    if (workflow) rows.push(workflow);
    const cursor = nonBlank(record.cursor);
    if (cursor) nextCursor = cursor;
  }
  return { rows, nextCursor };
}

/** The task slug wins. The blueprint name is the fallback. */
export function pickEnrichmentWorkflow(rows: readonly WorkflowRow[]): WorkflowRow | null {
  return rows.find((row) => row.slug === ENRICHMENT_WORKFLOW.slug) ??
    rows.find((row) => row.name === ENRICHMENT_WORKFLOW.name) ??
    null;
}

function labelValue(
  labels: unknown,
  name: string,
): string | null {
  if (!Array.isArray(labels)) return null;
  for (const label of labels) {
    if (!label || typeof label !== "object") continue;
    const row = label as Record<string, unknown>;
    if (row.name === name) return nonBlank(row.value);
  }
  return null;
}

export function readLogPage(body: unknown): { lines: LogLine[]; hasMore: boolean } {
  if (!body || typeof body !== "object") return { lines: [], hasMore: false };
  const record = body as Record<string, unknown>;
  const logs = record.logs;
  if (!Array.isArray(logs)) return { lines: [], hasMore: false };
  const lines: LogLine[] = [];
  for (const item of logs) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = nonBlank(row.id);
    const timestamp = nonBlank(row.timestamp);
    if (!id || !timestamp) continue;
    const message = redactLine(typeof row.message === "string" ? row.message : "");
    lines.push({
      id,
      timestamp,
      message,
      level: labelValue(row.labels, "level"),
      task: labelValue(row.labels, "task"),
      taskRun: labelValue(row.labels, "taskRun"),
    });
  }
  return { lines, hasMore: record.hasMore === true };
}

export function logsUrl(workflow: WorkflowRow, now: number): string {
  const url = new URL("https://api.render.com/v1/logs");
  url.searchParams.set("ownerId", workflow.ownerId);
  url.searchParams.append("resource", workflow.id);
  url.searchParams.set("direction", "backward");
  url.searchParams.set("limit", String(LOG_LIMIT));
  url.searchParams.append("type", "app");
  url.searchParams.set("startTime", new Date(now - LOG_WINDOW_MS).toISOString());
  return url.toString();
}

const RENDER = "https://api.render.com/v1";

type FetchResult =
  | { ok: true; body: unknown }
  | { ok: false; error: string; status: number };

async function renderGet(key: string, url: string): Promise<FetchResult> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${key}`,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    const why = err instanceof Error ? err.message : "request failed";
    return { ok: false, error: redactLine(why), status: 502 };
  }
  const text = await res.text();
  if (!res.ok) {
    const detail = redactLine(text).slice(0, 200);
    return {
      ok: false,
      error: detail || `Render returned ${res.status}`,
      status: 502,
    };
  }
  try {
    return { ok: true, body: text ? JSON.parse(text) : null };
  } catch {
    return { ok: false, error: "Render returned a body that is not JSON", status: 502 };
  }
}

async function findWorkflow(key: string): Promise<
  { ok: true; workflow: WorkflowRow } | { ok: false; error: string; status: number }
> {
  const rows: WorkflowRow[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 3; page++) {
    const url = new URL(`${RENDER}/workflows`);
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const listed = await renderGet(key, url.toString());
    if (!listed.ok) return listed;
    const parsed = readWorkflowPage(listed.body);
    rows.push(...parsed.rows);
    const found = pickEnrichmentWorkflow(rows);
    if (found) return { ok: true, workflow: found };
    if (!parsed.nextCursor || parsed.nextCursor === cursor) break;
    cursor = parsed.nextCursor;
  }
  return { ok: false, error: "Enrichment workflow not found", status: 404 };
}

/** admin-logs-list: the workflow, then its recent app lines. */
export async function listEnrichmentLogs(key: string): Promise<Response> {
  const workflow = await findWorkflow(key);
  if (!workflow.ok) return json({ ok: false, error: workflow.error }, workflow.status);

  const logs = await renderGet(key, logsUrl(workflow.workflow, Date.now()));
  if (!logs.ok) return json({ ok: false, error: logs.error }, logs.status);

  const page = readLogPage(logs.body);
  return json({
    ok: true,
    workflow: {
      id: workflow.workflow.id,
      name: workflow.workflow.name,
      slug: workflow.workflow.slug,
    },
    lines: page.lines,
    hasMore: page.hasMore,
    // The most lines one read asks for, so the console prints the number it
    // cut at instead of a copy of it (MESITA-6015).
    cap: LOG_LIMIT,
  });
}
