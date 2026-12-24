// A fake supabase-js client for the money tests (MESITA-3305): records every
// table operation and RPC, answers each from a handler the test writes.
// Only the chain the money modules use is modelled (from · select · insert ·
// upsert · update · delete · eq · in · is · not · or · lt · lte · gt · gte · order · range ·
// limit · maybeSingle · single · await). Test support only: nothing under functions/ imports it
// outside *.test.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type FakeOp = {
  table: string;
  kind: "select" | "insert" | "upsert" | "update" | "delete";
  /** `.eq("a", 1)` → { a: 1 }; `.in("s", [..])` → { "s:in": [..] }; `.is("x", null)` → { "x:is": null }; `.not("x","is",null)` → { "x:not": "is:null" }. */
  filters: Record<string, unknown>;
  payload?: unknown;
  columns?: string;
  single?: boolean;
  count?: boolean;
  /** `.upsert(p, { onConflict: "a,b" })` → "a,b". */
  onConflict?: string;
  /** `.order("c", { ascending: false })` → [{ column: "c", ascending: false }], in call order. */
  order?: Array<{ column: string; ascending: boolean }>;
  /** `.range(0, 99)` → [0, 99]. */
  range?: [number, number];
  /** `.limit(10)` → 10. */
  limit?: number;
};

export type FakeResult = { data?: unknown; error?: { code?: string; message: string } | null; count?: number | null };

type FakeHandlers = {
  table: (op: FakeOp) => FakeResult | Promise<FakeResult>;
  rpc: (name: string, args: Record<string, unknown>) => FakeResult | Promise<FakeResult>;
};

class Builder implements PromiseLike<FakeResult> {
  private op: FakeOp;
  constructor(private readonly handle: FakeHandlers["table"], private readonly log: FakeOp[], table: string) {
    this.op = { table, kind: "select", filters: {} };
  }
  select(columns?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op.kind === "select") this.op.columns = columns;
    if (opts?.count) this.op.count = true;
    return this;
  }
  insert(payload: unknown) {
    this.op.kind = "insert";
    this.op.payload = payload;
    return this;
  }
  upsert(payload: unknown, opts?: { onConflict?: string }) {
    this.op.kind = "upsert";
    this.op.payload = payload;
    if (opts?.onConflict) this.op.onConflict = opts.onConflict;
    return this;
  }
  update(payload: unknown) {
    this.op.kind = "update";
    this.op.payload = payload;
    return this;
  }
  delete() {
    this.op.kind = "delete";
    return this;
  }
  eq(k: string, v: unknown) {
    this.op.filters[k] = v;
    return this;
  }
  in(k: string, v: unknown) {
    this.op.filters[`${k}:in`] = v;
    return this;
  }
  is(k: string, v: unknown) {
    this.op.filters[`${k}:is`] = v;
    return this;
  }
  not(k: string, o: string, v: unknown) {
    this.op.filters[`${k}:not`] = `${o}:${String(v)}`;
    return this;
  }
  /** `.or("a.eq.1,b.eq.1")` → { or: "a.eq.1,b.eq.1" }. */
  or(expr: string) {
    this.op.filters.or = expr;
    return this;
  }
  lt(k: string, v: unknown) {
    this.op.filters[`${k}:lt`] = v;
    return this;
  }
  lte(k: string, v: unknown) {
    this.op.filters[`${k}:lte`] = v;
    return this;
  }
  gt(k: string, v: unknown) {
    this.op.filters[`${k}:gt`] = v;
    return this;
  }
  gte(k: string, v: unknown) {
    this.op.filters[`${k}:gte`] = v;
    return this;
  }
  order(column: string, opts?: { ascending?: boolean }) {
    (this.op.order ??= []).push({ column, ascending: opts?.ascending ?? true });
    return this;
  }
  range(from: number, to: number) {
    this.op.range = [from, to];
    return this;
  }
  limit(n: number) {
    this.op.limit = n;
    return this;
  }
  maybeSingle() {
    this.op.single = true;
    return this;
  }
  single() {
    this.op.single = true;
    return this;
  }
  then<T1 = FakeResult, T2 = never>(
    onfulfilled?: ((v: FakeResult) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((e: unknown) => T2 | PromiseLike<T2>) | null,
  ): PromiseLike<T1 | T2> {
    this.log.push(this.op);
    return Promise.resolve()
      .then(() => this.handle(this.op))
      .then((r) => ({ data: r.data ?? null, error: r.error ?? null, count: r.count ?? null }))
      .then(onfulfilled, onrejected);
  }
}

type FakeAdmin = {
  client: SupabaseClient;
  ops: FakeOp[];
  /** `filters`, only when one was chained on a set-returning function: `.in("c", [..])` → { "c:in": [..] }. */
  rpcs: Array<{ name: string; args: Record<string, unknown>; filters?: Record<string, unknown> }>;
};

/**
 * A money test names every table operation and RPC it expects: with no handler for one,
 * the call throws, so a test that forgot a handler fails instead of passing on a made-up
 * answer. `lenient: true` restores the old defaults (empty table answer, `{ ok: true }` rpc).
 */
export function fakeAdmin(handlers: Partial<FakeHandlers> & { lenient?: boolean } = {}): FakeAdmin {
  const ops: FakeOp[] = [];
  const rpcs: FakeAdmin["rpcs"] = [];
  const lenient = handlers.lenient === true;
  const table: FakeHandlers["table"] = handlers.table ?? (lenient ? () => ({ data: null }) : (op) => {
    throw new Error(`fakeAdmin: no table handler for ${op.kind} on ${op.table} (pass a handler, or lenient: true)`);
  });
  const rpc: FakeHandlers["rpc"] = handlers.rpc ?? (lenient ? () => ({ data: { ok: true } }) : (name) => {
    throw new Error(`fakeAdmin: no rpc handler for ${name} (pass a handler, or lenient: true)`);
  });
  const client = {
    from: (name: string) => new Builder(table, ops, name),
    // `.order()`, `.range()`, `.select()` and `.limit()` on a set-returning
    // function change nothing here: a fake answers fewer rows than a page.
    // `.in()` is recorded on the call and not applied: the handler answers
    // the rows, so a test can hand back one that was not asked for.
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      const call: FakeAdmin["rpcs"][number] = { name, args };
      rpcs.push(call);
      const answer = (async () => {
        const r = await rpc(name, args);
        return { data: r.data ?? null, error: r.error ?? null };
      })();
      const paged = Object.assign(answer, {
        order: () => paged,
        range: () => paged,
        select: () => paged,
        limit: () => paged,
        in: (k: string, v: unknown) => {
          (call.filters ??= {})[`${k}:in`] = v;
          return paged;
        },
      });
      return paged;
    },
  } as unknown as SupabaseClient;
  return { client, ops, rpcs };
}
