// The pure half of the contract-drops guard (MESITA-5427). No I/O: the CLI
// supabase/scripts/check-contract-drops.ts reads git and calls these.
//
// Supabase's GitHub integration applies a merge's migrations minutes BEFORE it
// redeploys the functions. For those minutes the functions built from the
// BASE tree run against the new schema, so a migration that drops, renames or
// tightens something they still use takes them down (MESITA-2828: Search 500s
// for 5 minutes; MESITA-5427: every place screen failed). The safe order is
// expand/contract: stop using it in one PR, change the schema in a later one.
//
// destructive() lists a migration's destructive statements, decide() fails
// those the base tree's non-test function code still uses, render() turns the
// result into the CLI's text. Rule: supabase/CLAUDE.md#contract-drops.

export type Kind = "table" | "view" | "function" | "type" | "schema" | "column" | "unresolved";

export type Exemption =
  | { kind: "pr"; pr: number; line: number }
  | { kind: "unused"; reason: string; line: number }
  | { kind: "invalid"; text: string; line: number };

export interface Destructive {
  file: string;
  /** 1-based line of the statement's first word. */
  line: number;
  offset: number;
  kind: Kind;
  /** The object. For "column", the table or view that holds the column. */
  name: string;
  column?: string;
  /** "drop": drop table/view/function/…, which a recreate can cancel; "revoke": revoke execute. */
  op: "drop" | "change" | "revoke";
  /** drop function: its argument list as written, to find the overload. */
  args?: string;
  /** One object per row, e.g. `alter table t drop column c`. */
  statement: string;
  exemption?: Exemption;
}

export interface FnDef {
  name: string;
  /** Argument types, the overload key. */
  key: string;
  args: { name: string; default: string }[];
  returns: string;
  offset: number;
}

export interface ViewDef {
  name: string;
  /** Output columns; null when the parser cannot read them. */
  columns: string[] | null;
  offset: number;
}

export interface Parsed {
  file: string;
  destructive: Destructive[];
  functions: FnDef[];
  views: ViewDef[];
}

/** The last definition of each function overload and each view in the base tree's migrations. */
export interface BaseDefs {
  functions: Map<string, FnDef[]>;
  views: Map<string, ViewDef>;
}

// ── Scanning ────────────────────────────────────────────────────────────────

const WORD = /[A-Za-z0-9_]/;

/**
 * Two copies of `raw`, same length, same newlines (so offsets and line numbers
 * carry over). `blank`: comments, string literals, dollar-quoted strings and
 * function/procedure bodies are spaces. `code`: only comments and
 * function/procedure bodies are spaces; string literals stay, for `execute`.
 * A DO block's body is scanned as SQL: its `$tag$` delimiters become `;`.
 */
export function scanSql(raw: string): { blank: string; code: string } {
  const n = raw.length;
  const b = raw.split("");
  const c = raw.split("");
  const wipe = (arr: string[], from: number, to: number) => {
    for (let k = from; k < to && k < n; k++) if (arr[k] !== "\n") arr[k] = " ";
  };
  const boundary = (at: number, len: number) => {
    wipe(b, at, at + len);
    wipe(c, at, at + len);
    b[at] = ";";
    c[at] = ";";
  };
  let stmtStart = 0;
  let doTag: string | null = null;
  let i = 0;
  while (i < n) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (ch === "-" && next === "-") {
      let end = raw.indexOf("\n", i);
      if (end === -1) end = n;
      wipe(b, i, end);
      wipe(c, i, end);
      i = end;
      continue;
    }
    if (ch === "/" && next === "*") {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (raw[j] === "/" && raw[j + 1] === "*") {
          depth++;
          j += 2;
        } else if (raw[j] === "*" && raw[j + 1] === "/") {
          depth--;
          j += 2;
        } else j++;
      }
      wipe(b, i, j);
      wipe(c, i, j);
      i = j;
      continue;
    }
    if (ch === "'") {
      const escapes = i > 0 && (raw[i - 1] === "e" || raw[i - 1] === "E") && !(i > 1 && WORD.test(raw[i - 2]));
      let j = i + 1;
      while (j < n) {
        if (escapes && raw[j] === "\\") {
          j += 2;
          continue;
        }
        if (raw[j] === "'") {
          if (raw[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      wipe(b, i + 1, j);
      i = j + 1;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < n) {
        if (raw[j] === '"') {
          if (raw[j + 1] === '"') {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      i = j + 1;
      continue;
    }
    if (ch === "$" && !(i > 0 && WORD.test(raw[i - 1]))) {
      const m = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(raw.slice(i, i + 80));
      if (m) {
        const tag = m[0];
        if (doTag === tag) {
          boundary(i, tag.length);
          doTag = null;
          stmtStart = i + 1;
          i += tag.length;
          continue;
        }
        const head = b.slice(stmtStart, i).join("");
        if (doTag === null && /\bdo(?:\s+language\s+\w+)?\s*$/i.test(head)) {
          boundary(i, tag.length);
          doTag = tag;
          stmtStart = i + 1;
          i += tag.length;
          continue;
        }
        const close = raw.indexOf(tag, i + tag.length);
        const end = close === -1 ? n : close + tag.length;
        wipe(b, i, end);
        if (doTag === null && /\bcreate\s+(?:or\s+replace\s+)?(?:function|procedure)\b/i.test(head)) wipe(c, i, end);
        i = end;
        continue;
      }
    }
    if (ch === ";") stmtStart = i + 1;
    i++;
  }
  return { blank: b.join(""), code: c.join("") };
}

/** Statement starts: file start, after `;`, and (for DO bodies) after begin/then/else/loop. */
function statementStarts(blank: string): number[] {
  const out = new Set<number>();
  for (const m of blank.matchAll(/^|;|\b(?:begin|then|else|loop)\b/gi)) {
    let p = (m.index ?? 0) + m[0].length;
    while (p < blank.length && /\s/.test(blank[p])) p++;
    if (p < blank.length && blank[p] !== ";") out.add(p);
  }
  return [...out].sort((a, z) => a - z);
}

function norm(s: string): string {
  return s.replace(/"/g, "").replace(/\s+/g, " ").trim().toLowerCase()
    .replace(/(^|[\s,(])public\./g, "$1");
}

/** Split on commas outside parentheses. */
export function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function objName(token: string): string {
  const t = token.trim().replace(/[;*]+$/, "").replace(/\(.*$/s, "").trim();
  const parts = t.split(".");
  return parts[parts.length - 1];
}

type Hit = { kind: Kind; name: string; column?: string; op: Destructive["op"]; args?: string; statement: string };

const NOT_A_COLUMN = new Set(["constraint", "primary", "unique", "foreign", "check", "exclude"]);

/** The destructive objects of one normalized statement, anchored at its start. */
function matchStatement(s: string): Hit[] {
  const hits: Hit[] = [];
  let m = /^drop (table|view|materialized view|type|schema) (?:if exists )?(.+?)(?: (?:cascade|restrict))?$/.exec(s);
  if (m) {
    const what = m[1];
    const kind: Kind = what === "table" ? "table" : what === "type" ? "type" : what === "schema" ? "schema" : "view";
    for (const part of splitTop(m[2])) {
      const name = objName(part);
      if (name) hits.push({ kind, name, op: "drop", statement: `drop ${what} ${name}` });
    }
    return hits;
  }
  m = /^drop function (?:if exists )?(.+?)(?: (?:cascade|restrict))?$/.exec(s);
  if (m) {
    for (const part of splitTop(m[1])) {
      const name = objName(part);
      const args = /\((.*)\)\s*$/s.exec(part)?.[1];
      if (name) hits.push({ kind: "function", name, op: "drop", args, statement: `drop function ${name}` });
    }
    return hits;
  }
  m = /^alter table (?:if exists )?(?:only )?(\S+) (.+)$/.exec(s);
  if (m) {
    const table = objName(m[1]);
    const rest = m[2];
    const toTable = /^rename to (\S+)/.exec(rest);
    if (toTable) {
      return [{ kind: "table", name: table, op: "change", statement: `alter table ${table} rename to ${objName(toTable[1])}` }];
    }
    const col = /^rename (?:column )?(\S+) to (\S+)/.exec(rest);
    if (col) {
      if (col[1] === "constraint") return [];
      const c = objName(col[1]);
      return [{ kind: "column", name: table, column: c, op: "change", statement: `alter table ${table} rename column ${c} to ${objName(col[2])}` }];
    }
    for (const action of splitTop(rest)) {
      let a = /^drop (?:column )?(?:if exists )?(\S+)/.exec(action);
      if (a && !/^drop constraint\b/.test(action)) {
        const c = objName(a[1]);
        hits.push({ kind: "column", name: table, column: c, op: "change", statement: `alter table ${table} drop column ${c}` });
        continue;
      }
      a = /^alter (?:column )?(\S+) (?:set data )?type\b/.exec(action);
      if (a) {
        const c = objName(a[1]);
        hits.push({ kind: "column", name: table, column: c, op: "change", statement: `alter table ${table} alter column ${c} type` });
        continue;
      }
      a = /^alter (?:column )?(\S+) set not null\b/.exec(action);
      if (a) {
        const c = objName(a[1]);
        hits.push({ kind: "column", name: table, column: c, op: "change", statement: `alter table ${table} alter column ${c} set not null` });
        continue;
      }
      a = /^add (?:column )?(?:if not exists )?(\S+) (.+)$/.exec(action);
      if (
        a && !NOT_A_COLUMN.has(a[1]) && /\bnot null\b/.test(a[2]) &&
        !/\b(?:default|generated|identity)\b/.test(a[2]) && !/^(?:big|small)?serial\d?\b/.test(a[2])
      ) {
        // The new column is not on base; the old inserts into the table are what break.
        const c = objName(a[1]);
        hits.push({ kind: "table", name: table, column: c, op: "change", statement: `alter table ${table} add column ${c} not null (no default)` });
      }
    }
    return hits;
  }
  m = /^alter function ([^\s(]+) ?(?:\(.*?\))? rename to (\S+)/.exec(s);
  if (m) {
    const name = objName(m[1]);
    return [{ kind: "function", name, op: "change", statement: `alter function ${name} rename to ${objName(m[2])}` }];
  }
  m = /^alter type (\S+) rename value\b/.exec(s);
  if (m) {
    const name = objName(m[1]);
    return [{ kind: "type", name, op: "change", statement: `alter type ${name} rename value` }];
  }
  m = /^revoke (?:grant option for )?execute on function (.+?) from /.exec(s);
  if (m) {
    for (const part of splitTop(m[1])) {
      const name = objName(part);
      if (name) hits.push({ kind: "function", name, op: "revoke", statement: `revoke execute on function ${name}` });
    }
  }
  return hits;
}

const UNRESOLVED = "__unresolved__";

/** `execute format('…', …)` / `execute '…' || x`: rebuild the text, placeholders unresolved. */
function matchExecute(code: string): Hit[] {
  const lits: string[] = [];
  for (const m of code.matchAll(/'((?:[^']|'')*)'|\$([A-Za-z_]\w*)?\$([\s\S]*?)\$\2\$/g)) {
    lits.push((m[1] ?? m[3] ?? "").replace(/''/g, "'"));
  }
  if (!lits.length) return [];
  let text = lits.join(` ${UNRESOLVED} `).replace(/%(?:\d+\$)?[sIL]/g, UNRESOLVED);
  if (code.includes("||")) text += ` ${UNRESOLVED}`;
  const hits: Hit[] = [];
  for (const piece of text.split(";")) {
    for (const h of matchStatement(norm(piece))) {
      if (h.name.includes(UNRESOLVED) || h.column?.includes(UNRESOLVED)) {
        // Only a drop or rename built at run time is unresolved (a revoke loop
        // re-locking functions it just created is not).
        if (h.op === "revoke") continue;
        return [{ kind: "unresolved", name: "?", op: "change", statement: `execute ${norm(code).slice(8, 200)}` }];
      }
      hits.push(h);
    }
  }
  return hits;
}

// ── Definitions (for drop + recreate) ───────────────────────────────────────

const TYPE_ALIAS: [RegExp, string][] = [
  [/\btimestamptz\b/g, "timestamp with time zone"],
  [/\btimetz\b/g, "time with time zone"],
  [/\bint4?\b/g, "integer"],
  [/\bint8\b/g, "bigint"],
  [/\bint2\b/g, "smallint"],
  [/\bbool\b/g, "boolean"],
  [/\bvarchar\b/g, "character varying"],
  [/\bfloat8\b/g, "double precision"],
  [/\bdecimal\b/g, "numeric"],
];

function compact(s: string): string {
  return norm(s).replace(/\s*([(),=])\s*/g, "$1");
}

function typeText(s: string): string {
  let t = compact(s);
  for (const [re, to] of TYPE_ALIAS) t = t.replace(re, to);
  return t;
}

function parseArgs(args: string): { args: FnDef["args"]; key: string } {
  const out: FnDef["args"] = [];
  const types: string[] = [];
  for (const arg of splitTop(args)) {
    const d = /^(.*?)(?:\s+default\s+|\s*=\s*)(.*)$/.exec(arg);
    const head = (d ? d[1] : arg).trim().split(/\s+/);
    if (/^(?:in|out|inout|variadic)$/.test(head[0]) && head.length > 1) head.shift();
    const named = head.length > 1;
    out.push({ name: named ? head[0] : "", default: d ? compact(d[2]) : "" });
    types.push(typeText((named ? head.slice(1) : head).join(" ")));
  }
  return { args: out, key: types.join(",") };
}

const FN_OPTION =
  /\s(?:language|as|security|stable|immutable|volatile|strict|called|parallel|cost|rows|set|window|leakproof|not|support|transform|external)\b/g;

function parseFunction(blank: string, code: string, p: number, end: number): FnDef | null {
  const s = norm(blank.slice(p, end));
  const m = /^create (?:or replace )?function ([^\s(]+)/.exec(s);
  if (!m) return null;
  const open = blank.indexOf("(", p);
  if (open === -1 || open > end) return null;
  let depth = 0;
  let close = -1;
  for (let k = open; k < end; k++) {
    if (blank[k] === "(") depth++;
    else if (blank[k] === ")" && --depth === 0) {
      close = k;
      break;
    }
  }
  if (close === -1) return null;
  const { args, key } = parseArgs(norm(code.slice(open + 1, close)));
  const rest = ` ${norm(blank.slice(close + 1, end))}`;
  const r = /^ returns (.*)$/.exec(rest);
  let returns = "";
  if (r) {
    const tail = ` ${r[1]}`;
    let cut = tail.length;
    for (const o of tail.matchAll(FN_OPTION)) {
      const before = tail.slice(0, o.index);
      if (before.split("(").length === before.split(")").length) {
        cut = o.index;
        break;
      }
    }
    returns = typeText(tail.slice(0, cut));
  }
  return { name: objName(m[1]), key, args, returns, offset: p };
}

const KEYWORD_ALIAS = new Set(["end", "desc", "asc", "null", "true", "false"]);

function outputName(item: string): string | null {
  const t = item.trim();
  let m = /\bas ([a-z_][a-z0-9_$]*)$/.exec(t);
  if (m) return m[1];
  if (t === "*" || /\.\*$/.test(t)) return null;
  m = /^([a-z_][a-z0-9_$]*(?:\.[a-z_][a-z0-9_$]*)*)(?:::.*)?$/.exec(t);
  if (m) return objName(m[1]);
  m = /\S\s+([a-z_][a-z0-9_$]*)$/.exec(t);
  if (m && !KEYWORD_ALIAS.has(m[1])) return m[1];
  m = /^([a-z_][a-z0-9_$]*)\s*\(/.exec(t);
  if (m) return m[1];
  return "?column?";
}

/** Output columns of `select …` (the first top-level select); null when unreadable. */
export function selectColumns(query: string): string[] | null {
  let depth = 0;
  let start = -1;
  let stop = query.length;
  for (let k = 0; k < query.length; k++) {
    const ch = query[k];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth === 0 && (k === 0 || !WORD.test(query[k - 1]))) {
      if (start === -1 && /^select\b/.test(query.slice(k, k + 7))) start = k + 6;
      else if (start !== -1 && /^(?:from|union|except|intersect)\b/.test(query.slice(k, k + 10))) {
        stop = k;
        break;
      }
    }
  }
  if (start === -1) return null;
  const list = query.slice(start, stop).trim().replace(/^(?:distinct(?: on ?\(.*?\))?|all) /, "");
  const cols: string[] = [];
  for (const item of splitTop(list)) {
    const name = outputName(item);
    if (name === null) return null;
    cols.push(name);
  }
  return cols.length ? cols : null;
}

function parseView(blank: string, p: number, end: number): ViewDef | null {
  const s = norm(blank.slice(p, end));
  const m = /^create (?:or replace )?(?:materialized )?view (?:if not exists )?([^\s(]+) ?(?:\(([^)]*)\) ?)?(?:with ?\(.*?\) ?)?as (.*)$/.exec(s);
  if (!m) return null;
  const columns = m[2] ? splitTop(m[2]).map(objName) : selectColumns(m[3]);
  return { name: objName(m[1]), columns, offset: p };
}

// ── One migration ───────────────────────────────────────────────────────────

const EXEMPT_RE = /^\s*--\s*contract-drop-ok:\s*(.*?)\s*$/;

function exemptionsOf(raw: string): { offset: number; ex: Exemption }[] {
  const out: { offset: number; ex: Exemption }[] = [];
  let offset = 0;
  raw.split("\n").forEach((text, idx) => {
    const m = EXEMPT_RE.exec(text);
    if (m) {
      const line = idx + 1;
      const pr = /^#(\d+)\b/.exec(m[1]);
      const unused = /^unused\s+(\S.*)$/.exec(m[1]);
      const ex: Exemption = pr
        ? { kind: "pr", pr: Number(pr[1]), line }
        : unused
        ? { kind: "unused", reason: unused[1], line }
        : { kind: "invalid", text: m[1], line };
      out.push({ offset: offset + text.length, ex });
    }
    offset += text.length + 1;
  });
  return out;
}

export function parseMigration(rawInput: string, file = "migration.sql"): Parsed {
  const raw = rawInput.replace(/^﻿/, "");
  const { blank, code } = scanSql(raw);
  const lineAt = (() => {
    const starts = [0];
    for (let k = 0; k < raw.length; k++) if (raw[k] === "\n") starts.push(k + 1);
    return (off: number) => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= off) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
  })();
  const destructive: Destructive[] = [];
  const functions: FnDef[] = [];
  const views: ViewDef[] = [];
  for (const p of statementStarts(blank)) {
    let end = blank.indexOf(";", p);
    if (end === -1) end = blank.length;
    const s = norm(blank.slice(p, end));
    if (!s) continue;
    if (s.startsWith("create ")) {
      const fn = parseFunction(blank, code, p, end);
      if (fn) functions.push(fn);
      const view = fn ? null : parseView(blank, p, end);
      if (view) views.push(view);
      continue;
    }
    const hits = /^execute\b/.test(s) ? matchExecute(code.slice(p, end)) : matchStatement(s);
    for (const h of hits) destructive.push({ file, line: lineAt(p), offset: p, ...h });
  }
  // Each exemption covers the next destructive statement after its comment
  // (every object that statement names).
  for (const { offset, ex } of exemptionsOf(raw)) {
    const first = destructive.find((d) => d.offset > offset);
    if (!first) continue;
    for (const d of destructive) if (d.offset === first.offset && !d.exemption) d.exemption = ex;
  }
  return { file, destructive, functions, views };
}

/** Last definition of every function overload and view, migrations in filename order. */
export function baseDefinitions(files: { file: string; raw: string }[]): BaseDefs {
  const fns = new Map<string, Map<string, FnDef>>();
  const views = new Map<string, ViewDef>();
  for (const { file, raw } of [...files].sort((a, z) => a.file.localeCompare(z.file))) {
    const p = parseMigration(raw, file);
    type Ev = { offset: number; run: () => void };
    const events: Ev[] = [
      ...p.functions.map((f) => ({
        offset: f.offset,
        run: () => {
          if (!fns.has(f.name)) fns.set(f.name, new Map());
          fns.get(f.name)!.set(f.key, f);
        },
      })),
      ...p.views.map((v) => ({ offset: v.offset, run: () => void views.set(v.name, v) })),
      ...p.destructive.filter((d) => d.op === "drop").map((d) => ({
        offset: d.offset,
        run: () => {
          if (d.kind === "view") views.delete(d.name);
          if (d.kind !== "function") return;
          if (d.args === undefined) fns.delete(d.name);
          else fns.get(d.name)?.delete(parseArgs(d.args).key);
        },
      })),
    ];
    for (const e of events.sort((a, z) => a.offset - z.offset)) e.run();
  }
  return { functions: new Map([...fns].map(([k, v]) => [k, [...v.values()]])), views };
}

/**
 * A recreated function keeps the contract of its base definition when it
 * returns the same type (a `returns table(…)` may add columns), keeps every
 * base argument (same name, same default) and adds only arguments that have a
 * default: every call the base functions make still resolves and reads. A
 * base argument with a default may go when `argUsed` says the base function
 * code never names it.
 */
export function sameContract(base: FnDef, next: FnDef, argUsed: (arg: string) => boolean = () => true): boolean {
  if (base.returns !== next.returns) {
    const was = /^table\((.*)\)$/.exec(base.returns);
    const now = /^table\((.*)\)$/.exec(next.returns);
    if (!was || !now) return false;
    const cols = splitTop(now[1]);
    if (!splitTop(was[1]).every((c) => cols.includes(c))) return false;
  }
  const kept = base.args.every((a) =>
    next.args.some((b) => b.name === a.name && b.default === a.default) ||
    (a.default !== "" && a.name !== "" && !next.args.some((b) => b.name === a.name) && !argUsed(a.name))
  );
  const added = next.args.filter((b) => !base.args.some((a) => a.name === b.name));
  return kept && added.every((b) => b.default !== "");
}

/**
 * The destructive statements of a PR's added migrations (filename order).
 * A function dropped and recreated in the PR (later, or earlier as another
 * overload) keeping the contract of its base definition (sameContract) is not
 * destructive; nor is the `revoke execute` that locks a function the PR created.
 * A view dropped and recreated is destructive only for the output columns it
 * loses against its last base definition; a definition the parser cannot read
 * (or cannot find) leaves the drop destructive.
 */
export function destructiveAcross(
  migrations: { file: string; raw: string }[],
  base: BaseDefs = { functions: new Map(), views: new Map() },
  argUsed?: (arg: string) => boolean,
): Destructive[] {
  const parsed = [...migrations].sort((a, z) => a.file.localeCompare(z.file)).map((m) => parseMigration(m.raw, m.file));
  const later = <T extends { offset: number; name: string }>(fi: number, off: number, name: string, pick: (p: Parsed) => T[]) => {
    for (let k = fi; k < parsed.length; k++) {
      const hit = pick(parsed[k]).find((d) => d.name === name && (k > fi || d.offset > off));
      if (hit) return hit;
    }
    return null;
  };
  // A function (re)created earlier in the PR gets EXECUTE for every role by
  // default; revoking it right after is the lockdown, not a change to base.
  const earlier = (fi: number, off: number, name: string) =>
    parsed.some((p, k) => k <= fi && p.functions.some((f) => f.name === name && (k < fi || f.offset < off)));
  const out: Destructive[] = [];
  parsed.forEach((p, fi) => {
    for (const d of p.destructive) {
      if (d.op === "drop" && d.kind === "function") {
        const overloads = base.functions.get(d.name) ?? [];
        const key = d.args === undefined ? null : parseArgs(d.args).key;
        const prev = overloads.filter((b) => b.key === key);
        // What survives: any later create, or an earlier create of another overload.
        const survivors = parsed.flatMap((x, k) =>
          x.functions.filter((f) =>
            f.name === d.name && (k > fi || (k === fi && f.offset > d.offset) || (key !== null && f.key !== key))
          )
        );
        const compatible = (b: FnDef) => survivors.some((re) => sameContract(b, re, argUsed));
        if (survivors.length && (prev.length ? prev : overloads).length && (prev.length ? prev : overloads).every(compatible)) continue;
      }
      if (d.op === "revoke" && earlier(fi, d.offset, d.name)) continue;
      if (d.op === "drop" && d.kind === "view") {
        const re = later(fi, d.offset, d.name, (x) => x.views);
        const prev = base.views.get(d.name);
        if (re && re.columns && prev?.columns) {
          for (const c of prev.columns.filter((c) => !re.columns!.includes(c))) {
            out.push({ ...d, kind: "column", column: c, op: "change", statement: `drop view ${d.name} (recreated without column ${c})` });
          }
          continue;
        }
      }
      out.push(d);
    }
  });
  return out;
}

/** One migration's destructive statements; `base` enables the recreate comparison. */
export function destructive(raw: string, opts: { file?: string; base?: BaseDefs } = {}): Destructive[] {
  return destructiveAcross([{ file: opts.file ?? "migration.sql", raw }], opts.base);
}

/** Names the CLI must look up in the base tree's function code. */
export function namesToLookUp(statements: Destructive[]): string[] {
  const names = new Set<string>();
  for (const d of statements) {
    if (d.kind === "unresolved") continue;
    names.add(d.name);
    if (d.kind === "column" && d.column) names.add(d.column);
  }
  return [...names].sort();
}

// ── Decision ────────────────────────────────────────────────────────────────

export type Status = "fail" | "unused" | "exempt" | "refused";

export interface Verdict {
  statement: Destructive;
  status: Status;
  /** Base non-test function files that still use it. */
  usedBy: string[];
  /** Why an exemption was refused. */
  why?: string;
}

export type Result =
  | { code: "OK" | "CONTRACT_DROP" | "CONTRACT_DROP_EXEMPT_UNVERIFIED"; range: string; verdicts: Verdict[] }
  | { code: "CONTRACT_DROP_USAGE" | "CONTRACT_DROP_GIT" | "CONTRACT_DROP_INTERNAL"; message: string; detail?: string; base?: string };

export interface DecideInput {
  statements: Destructive[];
  /** name → base non-test function files where it appears as a whole word. */
  usedOnBase: Record<string, string[]>;
  /** PR number → verification of a `-- contract-drop-ok: #<PR>` exemption. */
  exemptions?: Record<number, { ok: boolean; why: string }>;
  /** e.g. "base a1b2c3d..head e4f5a6b". */
  range?: string;
}

// TypeScript source with line and block comments blanked; string literals kept.
export function stripComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === "/" && next === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e === -1 ? n : e + 2;
      out += src.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      let j = i + 1;
      while (j < n && src[j] !== ch) {
        if (src[j] === "\\") j++;
        else if (ch !== "`" && src[j] === "\n") break;
        j++;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Whether `word` appears as a whole word in the code (comments are not a use). */
export function usesWord(src: string, word: string): boolean {
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_])${esc}(?![A-Za-z0-9_])`).test(stripComments(src));
}

/** Files that use a statement's object: whole-word name, or table AND column in the same file. */
export function usedBy(d: Destructive, usedOnBase: Record<string, string[]>): string[] {
  if (d.kind === "unresolved") return [];
  const onTable = usedOnBase[d.name] ?? [];
  if (d.kind !== "column" || !d.column) return onTable;
  const onColumn = new Set(usedOnBase[d.column] ?? []);
  return onTable.filter((f) => onColumn.has(f));
}

/**
 * A non-exempt destructive statement fails when the base tree's non-test
 * function code still uses its name; an unresolved name (`execute format`)
 * always fails unless exempted.
 */
export function decide(input: DecideInput): Result {
  const verdicts: Verdict[] = input.statements.map((d) => {
    const files = usedBy(d, input.usedOnBase);
    const used = d.kind === "unresolved" || files.length > 0;
    if (!used) return { statement: d, status: "unused", usedBy: files };
    const ex = d.exemption;
    if (!ex) return { statement: d, status: "fail", usedBy: files };
    if (ex.kind === "unused") return { statement: d, status: "exempt", usedBy: files };
    if (ex.kind === "invalid") {
      return { statement: d, status: "refused", usedBy: files, why: `malformed exemption "${ex.text}" (write #<PR> or unused <reason>)` };
    }
    const v = input.exemptions?.[ex.pr];
    if (v?.ok) return { statement: d, status: "exempt", usedBy: files };
    return { statement: d, status: "refused", usedBy: files, why: v?.why ?? `#${ex.pr} was not verified` };
  });
  const range = input.range ?? "";
  if (verdicts.some((v) => v.status === "refused")) return { code: "CONTRACT_DROP_EXEMPT_UNVERIFIED", range, verdicts };
  if (verdicts.some((v) => v.status === "fail")) return { code: "CONTRACT_DROP", range, verdicts };
  return { code: "OK", range, verdicts };
}

// ── Output ──────────────────────────────────────────────────────────────────

export interface Rendered {
  stdout: string;
  stderr: string;
  /** Markdown for $GITHUB_STEP_SUMMARY. */
  summary: string;
  exitCode: 0 | 1 | 2;
}

export const USAGE = [
  "usage: deno task contract-drops --base <ref> [--head <ref>]",
  "  --base <ref>  what is deployed now. CI: HEAD^1 (the PR's base). Locally: origin/main",
  "  --head <ref>  the change. Omitted: merge-base(<base>, HEAD)..HEAD plus uncommitted migrations",
  "example: cd supabase && deno task contract-drops --base origin/main",
].join("\n");

const MAX_FILES = 10;

function where(d: Destructive): string {
  return `${d.file}:${d.line}  ${d.statement}`;
}

function exemptionText(ex: Exemption): string {
  return ex.kind === "pr" ? `#${ex.pr}` : ex.kind === "unused" ? `unused ${ex.reason}` : ex.text;
}

function block(title: string, body: string): string {
  return `### ${title}\n\n\`\`\`\n${body}\n\`\`\`\n`;
}

function exemptionsSummary(verdicts: Verdict[]): string {
  const rows = verdicts.filter((v) => v.status === "exempt").map((v) => {
    const ex = v.statement.exemption!;
    const loud = ex.kind === "unused" ? "**UNUSED EXEMPTION, checked by hand only:** " : "";
    return `- ${loud}\`${where(v.statement)}\` — \`-- contract-drop-ok: ${exemptionText(ex)}\``;
  });
  return rows.length ? `\n**Exemptions**\n\n${rows.join("\n")}\n` : "";
}

export function render(result: Result): Rendered {
  const fixGit = (base?: string) => `fix: git fetch origin ${base ?? "<base>"} then re-run (no side effects)`;
  switch (result.code) {
    case "OK": {
      const n = result.verdicts.length;
      const stdout = `contract-drops: ok, ${n} destructive statement(s), none still used by the base functions (${result.range})`;
      const unused = result.verdicts.filter((v) => v.status === "unused").map((v) => `- \`${where(v.statement)}\` (unused on base)`);
      const summary = `### Contract drops: ok\n\n${stdout}\n` + (unused.length ? `\n${unused.join("\n")}\n` : "") +
        exemptionsSummary(result.verdicts);
      return { stdout, stderr: "", summary, exitCode: 0 };
    }
    case "CONTRACT_DROP": {
      const failing = result.verdicts.filter((v) => v.status === "fail");
      const lines = [
        `CONTRACT_DROP: ${failing.length} destructive statement(s) drop or change something the deployed functions still use (${result.range})`,
      ];
      for (const v of failing) {
        lines.push(`  ${where(v.statement)}`);
        if (v.statement.kind === "unresolved") {
          lines.push("    name unresolved: execute builds it at run time, so the guard cannot check it");
        } else {
          const more = v.usedBy.length > MAX_FILES ? ` (+${v.usedBy.length - MAX_FILES} more)` : "";
          lines.push(`    still used on base by: ${v.usedBy.slice(0, MAX_FILES).join(", ")}${more}`);
        }
      }
      lines.push(
        "Why: migrations apply minutes before functions redeploy, so the deployed functions run against the new schema (MESITA-2828, MESITA-5427).",
        "Recovery: no side effects; edit and push to re-run.",
        "fix: 1) keep the code change here and remove this statement from the migration; 2) once this PR's deploy is live, add it in a follow-up PR (base will no longer use it, so it passes); 3) if a merged PR already removed the last use, write `-- contract-drop-ok: #<that PR>`; if nothing ever used it, `-- contract-drop-ok: unused <reason>`. Rule: supabase/CLAUDE.md#contract-drops",
      );
      const stderr = lines.join("\n");
      return { stdout: "", stderr, summary: block("Contract drops: failed", stderr) + exemptionsSummary(result.verdicts), exitCode: 1 };
    }
    case "CONTRACT_DROP_EXEMPT_UNVERIFIED": {
      const refused = result.verdicts.filter((v) => v.status === "refused");
      const lines = [`CONTRACT_DROP_EXEMPT_UNVERIFIED: ${refused.length} exemption(s) refused (${result.range})`];
      for (const v of refused) {
        lines.push(`  ${where(v.statement)}`);
        lines.push(`    -- contract-drop-ok: ${exemptionText(v.statement.exemption!)} refused: ${v.why}`);
      }
      const failing = result.verdicts.filter((v) => v.status === "fail");
      if (failing.length) lines.push(`  and ${failing.length} unexempted statement(s) still used on base: ${failing.map((v) => where(v.statement)).join("; ")}`);
      lines.push(
        "Why: `#<PR>` must name a PR merged on base whose commit touched supabase/supabase/functions/ (the PR that removed the last use).",
        "fix: check with gh pr view <n> --json mergedAt,files; otherwise split the PR",
      );
      const stderr = lines.join("\n");
      return { stdout: "", stderr, summary: block("Contract drops: exemption refused", stderr), exitCode: 1 };
    }
    case "CONTRACT_DROP_USAGE": {
      const stderr = `CONTRACT_DROP_USAGE: ${result.message}\n${USAGE}\nfix: pass --base <ref>, e.g. deno task contract-drops --base origin/main`;
      return { stdout: "", stderr, summary: block("Contract drops: usage error", stderr), exitCode: 2 };
    }
    case "CONTRACT_DROP_GIT": {
      const stderr = [`CONTRACT_DROP_GIT: ${result.message}`, ...(result.detail ? [result.detail] : []), fixGit(result.base)].join("\n");
      return { stdout: "", stderr, summary: block("Contract drops: git error", stderr), exitCode: 2 };
    }
    case "CONTRACT_DROP_INTERNAL": {
      const stderr = [`CONTRACT_DROP_INTERNAL: ${result.message}`, ...(result.detail ? [result.detail] : []),
        "fix: the guard has no side effects; re-run, and if it repeats fix supabase/scripts/check-contract-drops.ts"].join("\n");
      return { stdout: "", stderr, summary: block("Contract drops: internal error", stderr), exitCode: 2 };
    }
  }
}
