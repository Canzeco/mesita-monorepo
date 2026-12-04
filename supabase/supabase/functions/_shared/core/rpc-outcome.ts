// MESITA-5454: a SQL function that changes state and can refuse answers
// jsonb {ok, code, …}. readOutcome reads that answer; anything else reads as
// refused.

export type RpcOutcome = { ok: boolean; code: string };

export function readOutcome(data: unknown): RpcOutcome {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const o = data as { ok?: unknown; code?: unknown };
    const ok = o.ok === true;
    return { ok, code: typeof o.code === "string" ? o.code : ok ? "ok" : "refused" };
  }
  return { ok: false, code: "refused" };
}
