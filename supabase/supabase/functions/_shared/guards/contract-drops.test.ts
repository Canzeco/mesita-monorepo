// contract-drops (MESITA-5427): the parser, the decision, the output, and one
// run of the CLI against a throwaway git repo.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { baseDefinitions, type Destructive, destructive, destructiveAcross } from "./contract-drops.ts";
import { decide, render, type Result, usedBy, usesWord } from "./contract-drops-decide.ts";

const rows = (sql: string, opts?: Parameters<typeof destructive>[1]) =>
  destructive(sql, opts).map((d) => d.statement);

Deno.test("every destructive form is listed", () => {
  const cases: [string, string[]][] = [
    ["drop table if exists public.t1 cascade;", ["drop table t1"]],
    ["drop view v1;", ["drop view v1"]],
    ["drop materialized view if exists mv1;", ["drop materialized view mv1"]],
    ["drop function public.f1(uuid, text);", ["drop function f1"]],
    ["drop function if exists f2;", ["drop function f2"]],
    ["drop type kind_enum;", ["drop type kind_enum"]],
    ["drop schema old_stuff cascade;", ["drop schema old_stuff"]],
    ["alter table t2 drop column c1;", ["alter table t2 drop column c1"]],
    ["alter table only t2 drop c2;", ["alter table t2 drop column c2"]],
    ["alter table t3 rename column a to b;", ["alter table t3 rename column a to b"]],
    ["alter table t3 rename a to b;", ["alter table t3 rename column a to b"]],
    ["alter table if exists t4 rename to t5;", ["alter table t4 rename to t5"]],
    ["alter function f3(uuid) rename to f4;", ["alter function f3 rename to f4"]],
    ["alter table t6 alter column c type bigint;", ["alter table t6 alter column c type"]],
    ["alter table t6 alter c set data type text;", ["alter table t6 alter column c type"]],
    ["alter table t6 alter column c set not null;", ["alter table t6 alter column c set not null"]],
    ["alter table t7 add column c text not null;", ["alter table t7 add column c not null (no default)"]],
    ["alter type mood rename value 'sad' to 'blue';", ["alter type mood rename value"]],
    ["revoke execute on function f5(uuid) from anon, authenticated;", ["revoke execute on function f5"]],
  ];
  for (const [sql, want] of cases) assertEquals(rows(sql), want, sql);
});

Deno.test("safe neighbours are not listed", () => {
  for (
    const sql of [
      "alter table t add column c text not null default '';",
      "alter table t add column c bigint generated always as identity not null;",
      "alter table t add column c bigserial not null;",
      "alter table t add column c text;",
      "alter table t drop constraint t_c_check;",
      "alter table t alter column c drop not null;",
      "alter table t rename constraint a to b;",
      "alter publication supabase_realtime drop table t;",
      "drop trigger if exists tr on t;",
      "drop index if exists t_idx;",
      "create table t (id uuid);",
    ]
  ) assertEquals(rows(sql), [], sql);
});

Deno.test("comments, strings and function bodies are blanked; DO blocks are scanned", () => {
  assertEquals(rows("-- drop table t;\n/* drop table u; */ select 'drop table v';"), []);
  assertEquals(
    rows("create function f() returns void language sql as $$ drop table t; $$;\ncreate function g() returns void as $body$ alter table u drop column c; $body$ language plpgsql;"),
    [],
  );
  assertEquals(
    rows("do $$ begin\n  if exists (select 1) then\n    alter table t drop column c;\n  end if;\nend $$;"),
    ["alter table t drop column c"],
  );
  assertEquals(rows("do $do$ begin drop table t; end $do$;"), ["drop table t"]);
});

Deno.test("execute builds: drop/rename with a run-time name is unresolved, others resolve or pass", () => {
  const unresolved = destructive("do $$ declare f text; begin\n  execute format('drop function if exists %s', f);\nend $$;");
  assertEquals(unresolved.map((d) => d.kind), ["unresolved"]);
  assertEquals(destructive("do $$ begin execute 'alter table ' || t || ' drop column c'; end $$;").map((d) => d.kind), ["unresolved"]);
  assertEquals(rows("do $$ begin execute 'drop table t'; end $$;"), ["drop table t"]);
  assertEquals(rows("do $$ begin execute format('alter table %I drop constraint %I', t, c); end $$;"), []);
  assertEquals(rows("do $$ begin execute format('revoke execute on function %s from anon', f); end $$;"), []);
});

Deno.test("names lose public. and quotes; multi-object statements list each object", () => {
  assertEquals(rows('drop table "public"."Orders_x", public.t2;'), ["drop table orders_x", "drop table t2"]);
  assertEquals(
    rows("alter table public.accts\n  drop column if exists a,\n  drop column b,\n  add constraint k check (true);"),
    ["alter table accts drop column a", "alter table accts drop column b"],
  );
  assertEquals(rows("drop function f(uuid, text), g(int);"), ["drop function f", "drop function g"]);
});

Deno.test("line numbers survive blanking", () => {
  const sql = [
    "-- header",
    "create function f() returns void as $$",
    "  select 1;",
    "  select 'x';",
    "$$ language sql;",
    "",
    "alter table t drop column c;",
  ].join("\n");
  assertEquals(destructive(sql).map((d) => d.line), [7]);
});

const BASE_FN = "create function f(p_a uuid, p_b int default 1) returns jsonb language sql as $$ select '{}'::jsonb $$;";
const base = baseDefinitions([{ file: "0001.sql", raw: BASE_FN }]);

Deno.test("a function recreated with its contract is not destructive; a changed contract is", () => {
  const recreate = (create: string, argUsed?: (a: string) => boolean) =>
    destructiveAcross([{ file: "0002.sql", raw: `drop function f(uuid, integer);\n${create}` }], base, argUsed).map((d) => d.statement);
  const body = "language sql as $$ select 1 $$;";
  assertEquals(recreate(`create function f(p_a uuid, p_b int default 1) returns jsonb ${body}`), []);
  assertEquals(recreate(`create function f(p_a uuid, p_b int default 1, p_c text default null) returns jsonb ${body}`), []);
  assertEquals(recreate(`create function f(p_x uuid, p_b int default 1) returns jsonb ${body}`), ["drop function f"]);
  assertEquals(recreate(`create function f(p_a uuid, p_b int default 2) returns jsonb ${body}`), ["drop function f"]);
  assertEquals(recreate(`create function f(p_a uuid, p_b int default 1) returns text ${body}`), ["drop function f"]);
  assertEquals(recreate(`create function f(p_a uuid, p_b int default 1, p_c text) returns jsonb ${body}`), ["drop function f"]);
  // A defaulted argument may go only when the base code never names it.
  assertEquals(recreate(`create function f(p_a uuid) returns jsonb ${body}`, () => false), []);
  assertEquals(recreate(`create function f(p_a uuid) returns jsonb ${body}`, () => true), ["drop function f"]);
  // Not recreated, or no base definition: destructive.
  assertEquals(destructiveAcross([{ file: "0002.sql", raw: "drop function f(uuid, integer);" }], base).length, 1);
  assertEquals(rows(`drop function f(uuid, integer);\ncreate function f(p_a uuid, p_b int default 1) returns jsonb ${body}`), ["drop function f"]);
});

Deno.test("a returns table may add columns; an earlier new overload survives the drop", () => {
  const b = baseDefinitions([{ file: "1.sql", raw: "create function g(p int) returns table (a int, b text) as $$ select 1, '' $$ language sql;" }]);
  const run = (raw: string) => destructiveAcross([{ file: "2.sql", raw }], b).map((d) => d.statement);
  assertEquals(run("drop function g(int);\ncreate function g(p int) returns table (a int, b text, c bool) as $$ $$ language sql;"), []);
  assertEquals(run("drop function g(int);\ncreate function g(p int) returns table (a int) as $$ $$ language sql;"), ["drop function g"]);
  assertEquals(run("create function g(p int, q text default 'x') returns table (a int, b text) as $$ $$ language sql;\ndrop function g(int);"), []);
});

Deno.test("revoke right after the PR creates the function is the lockdown, not a change", () => {
  assertEquals(rows("create function h() returns void as $$ $$ language sql;\nrevoke execute on function h() from public, anon;"), []);
});

Deno.test("a recreated view is destructive only for the columns it loses", () => {
  const b = baseDefinitions([{ file: "1.sql", raw: "create view pv with (security_invoker = true) as select p.id, p.name as title, x.score::int from p join x on true;" }]);
  const run = (raw: string) => destructiveAcross([{ file: "2.sql", raw }], b).map((d) => `${d.kind}:${d.name}:${d.column ?? ""}`);
  assertEquals(run("drop view pv;\ncreate view pv as select p.id, p.name as title, x.score, p.extra from p join x on true;"), []);
  assertEquals(run("drop view if exists public.pv;\ncreate view public.pv as select p.id, x.score from p, x;"), ["column:pv:title"]);
  assertEquals(run("drop view pv;\ncreate view pv as select * from p;"), ["view:pv:"]);
  assertEquals(destructive("drop view pv;\ncreate view pv as select 1 as id;").map((d) => d.kind), ["view"]);
});

Deno.test("an exemption comment covers the next destructive statement only", () => {
  const ds = destructive("-- contract-drop-ok: #5350\nalter table t drop column a, drop column b;\ndrop table u;\n-- contract-drop-ok: unused never read\ndrop table w;");
  assertEquals(ds.map((d) => [d.statement, d.exemption?.kind ?? null]), [
    ["alter table t drop column a", "pr"],
    ["alter table t drop column b", "pr"],
    ["drop table u", null],
    ["drop table w", "unused"],
  ]);
  assertEquals(destructive("-- contract-drop-ok: because\ndrop table t;")[0].exemption?.kind, "invalid");
});

Deno.test("comments are not a use; strings are", () => {
  assert(!usesWord("// reads fee_hold\n/* fee_hold */ const x = 1;", "fee_hold"));
  assert(usesWord('admin.from("accts").select("id, fee_hold")', "fee_hold"));
  assert(!usesWord('select("fee_hold_at")', "fee_hold"));
  assert(usesWord("const u = 'https://x.y/z'; const k = 'fee_hold';", "fee_hold"));
});

const stmt = (over: Partial<Destructive>): Destructive => ({
  file: "supabase/supabase/migrations/2_x.sql",
  line: 3,
  offset: 0,
  kind: "column",
  name: "accts",
  column: "fee_hold",
  op: "change",
  statement: "alter table accts drop column fee_hold",
  ...over,
});

Deno.test("decide: used on base fails, unused passes, columns need their table in the same file", () => {
  const used = { accts: ["a.ts", "b.ts"], fee_hold: ["b.ts", "c.ts"], status: ["c.ts"], orders: ["c.ts"] };
  assertEquals(usedBy(stmt({}), used), ["b.ts"]);
  assertEquals(decide({ statements: [stmt({})], usedOnBase: used }).code, "CONTRACT_DROP");
  // `status` dropped from accts, used only on another table's file: passes.
  assertEquals(decide({ statements: [stmt({ column: "status" })], usedOnBase: used }).code, "OK");
  assertEquals(decide({ statements: [stmt({ kind: "table", name: "gone", column: undefined })], usedOnBase: used }).code, "OK");
  assertEquals(decide({ statements: [stmt({ kind: "table", name: "orders", column: undefined })], usedOnBase: used }).code, "CONTRACT_DROP");
  assertEquals(decide({ statements: [stmt({ kind: "unresolved", name: "?" })], usedOnBase: {} }).code, "CONTRACT_DROP");
});

Deno.test("decide: exemptions", () => {
  const used = { accts: ["b.ts"], fee_hold: ["b.ts"] };
  const pr = stmt({ exemption: { kind: "pr", pr: 5350, line: 2 } });
  assertEquals(decide({ statements: [pr], usedOnBase: used, exemptions: { 5350: { ok: true, why: "merged" } } }).code, "OK");
  const refused = decide({ statements: [pr], usedOnBase: used, exemptions: { 5350: { ok: false, why: "not on base" } } });
  assertEquals(refused.code, "CONTRACT_DROP_EXEMPT_UNVERIFIED");
  assertEquals(decide({ statements: [stmt({ exemption: { kind: "unused", reason: "x", line: 2 } })], usedOnBase: used }).code, "OK");
  assertEquals(decide({ statements: [stmt({ exemption: { kind: "invalid", text: "x", line: 2 } })], usedOnBase: used }).code, "CONTRACT_DROP_EXEMPT_UNVERIFIED");
  assertEquals(decide({ statements: [stmt({ kind: "unresolved", name: "?", exemption: { kind: "unused", reason: "x", line: 2 } })], usedOnBase: {} }).code, "OK");
});

Deno.test("render: one format per code, first line names the code, last line is the fix", () => {
  const fail = render(decide({ statements: [stmt({})], usedOnBase: { accts: ["f/a.ts"], fee_hold: ["f/a.ts"] }, range: "base a..head b" }));
  const lines = fail.stderr.split("\n");
  assert(lines[0].startsWith("CONTRACT_DROP: 1 destructive statement(s)"));
  assertStringIncludes(fail.stderr, "supabase/supabase/migrations/2_x.sql:3  alter table accts drop column fee_hold");
  assertStringIncludes(fail.stderr, "still used on base by: f/a.ts");
  assert(lines.at(-1)!.startsWith("fix: 1) keep the code change here"));
  assertStringIncludes(lines.at(-1)!, "2) once this PR's deploy is live");
  assertStringIncludes(lines.at(-1)!, "3) if a merged PR already removed the last use");
  assertEquals(fail.exitCode, 1);
  assertStringIncludes(fail.summary, "CONTRACT_DROP:");

  const cases: [Result, string, number][] = [
    [decide({ statements: [stmt({ exemption: { kind: "pr", pr: 9, line: 1 } })], usedOnBase: { accts: ["a"], fee_hold: ["a"] } }), "CONTRACT_DROP_EXEMPT_UNVERIFIED:", 1],
    [{ code: "CONTRACT_DROP_USAGE", message: "--base is required" }, "CONTRACT_DROP_USAGE:", 2],
    [{ code: "CONTRACT_DROP_GIT", message: "git rev-parse failed", detail: "git version 2", base: "HEAD^1" }, "CONTRACT_DROP_GIT:", 2],
    [{ code: "CONTRACT_DROP_INTERNAL", message: "boom", detail: "at x" }, "CONTRACT_DROP_INTERNAL:", 2],
  ];
  for (const [result, first, code] of cases) {
    const r = render(result);
    const ls = r.stderr.split("\n");
    assert(ls[0].startsWith(first), r.stderr);
    assert(ls.at(-1)!.startsWith("fix:"), r.stderr);
    assertEquals(r.exitCode, code);
  }

  const ok = render(decide({ statements: [stmt({ exemption: { kind: "unused", reason: "never read", line: 2 } })], usedOnBase: { accts: ["a"], fee_hold: ["a"] } }));
  assertEquals(ok.exitCode, 0);
  assertEquals(ok.stderr, "");
  assertStringIncludes(ok.summary, "UNUSED EXEMPTION");
});

// ── The CLI, end to end, against a temporary repo ───────────────────────────

const CLI = new URL("../../../../scripts/check-contract-drops.ts", import.meta.url).pathname;

async function sh(cwd: string, cmd: string, args: string[], env: Record<string, string> = {}) {
  const out = await new Deno.Command(cmd, { args, cwd, env, stdout: "piped", stderr: "piped" }).output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

Deno.test("CLI: a drop the base still reads fails; the follow-up passes; a missing base is a git error", async () => {
  const dir = await Deno.makeTempDir({ prefix: "contract-drops-" });
  try {
    const git = async (...args: string[]) => {
      const r = await sh(dir, "git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
      if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const write = async (path: string, text: string) => {
      await Deno.mkdir(`${dir}/${path.split("/").slice(0, -1).join("/")}`, { recursive: true });
      await Deno.writeTextFile(`${dir}/${path}`, text);
    };
    await git("init", "-q");
    await write("supabase/supabase/migrations/0001_init.sql", "create table public.orders (id uuid, legacy_note text);\n");
    await write("supabase/supabase/functions/read-orders/index.ts", 'export const q = (db: any) => db.from("orders").select("id, legacy_note");\n');
    await write("supabase/supabase/functions/read-orders/index.test.ts", '// legacy_note orders\nconst t = "orders legacy_note";\n');
    await git("add", "-A");
    await git("commit", "-q", "-m", "reader");
    const reader = await git("rev-parse", "HEAD");
    await write("supabase/supabase/functions/read-orders/index.ts", 'export const q = (db: any) => db.from("orders").select("id");\n');
    await git("commit", "-q", "-am", "stop reading");
    const stopped = await git("rev-parse", "HEAD");
    await write("supabase/supabase/migrations/0002_drop.sql", "alter table public.orders drop column legacy_note;\n");
    await git("add", "-A");
    await git("commit", "-q", "-m", "drop");
    const dropped = await git("rev-parse", "HEAD");

    const summary = `${dir}/summary.md`;
    const run = (...args: string[]) =>
      sh(`${dir}/supabase`, Deno.execPath(), ["run", "--allow-read", "--allow-run=git", "--allow-env", "--allow-write", "--no-prompt", CLI, ...args], {
        GITHUB_STEP_SUMMARY: summary,
      });

    const fail = await run("--", "--base", reader, "--head", dropped);
    assertEquals(fail.code, 1, fail.stderr);
    assert(fail.stderr.startsWith("CONTRACT_DROP: 1 destructive"), fail.stderr);
    assertStringIncludes(fail.stderr, "supabase/supabase/migrations/0002_drop.sql:1  alter table orders drop column legacy_note");
    assertStringIncludes(fail.stderr, "supabase/supabase/functions/read-orders/index.ts");
    assert(!fail.stderr.includes("index.test.ts"), "test files are not uses");

    const pass = await run("--base", stopped, "--head", dropped);
    assertEquals(pass.code, 0, pass.stderr);
    assertStringIncludes(pass.stdout, "contract-drops: ok");

    const missing = await run("--base", "0123456789abcdef0123456789abcdef01234567", "--head", dropped);
    assertEquals(missing.code, 2);
    assert(missing.stderr.startsWith("CONTRACT_DROP_GIT:"), missing.stderr);

    const usage = await run("--head", dropped);
    assertEquals(usage.code, 2);
    assert(usage.stderr.startsWith("CONTRACT_DROP_USAGE:"), usage.stderr);

    const help = await run("--help");
    assertEquals(help.code, 0);
    assertStringIncludes(help.stdout, "usage: deno task contract-drops");

    const written = await Deno.readTextFile(summary);
    assertStringIncludes(written, "Contract drops: failed");
    assertStringIncludes(written, "Contract drops: ok");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
