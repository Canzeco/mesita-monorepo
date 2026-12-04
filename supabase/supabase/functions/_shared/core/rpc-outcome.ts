// MESITA-5454: a SQL function that changes state answers jsonb {ok, code, …}.
// readOutcome reads that answer. Until the last of these functions has moved
// (8g), it also reads the older scalar answers: a boolean (true = done) or a
// text code (`okCode` = done).

export type RpcOutcome = { ok: boolean; code: string };

export function readOutcome(data: unknown, okCode = "ok"): RpcOutcome {
  if (data && typeof data === "object" && !Array.isArray(data) && "ok" in data) {
    const o = data as { ok?: unknown; code?: unknown };
    const ok = o.ok === true;
    return { ok, code: typeof o.code === "string" ? o.code : ok ? okCode : "refused" };
  }
  if (typeof data === "boolean") return { ok: data, code: data ? okCode : "refused" };
  if (typeof data === "string") return { ok: data === okCode, code: data };
  return { ok: false, code: "refused" };
}
