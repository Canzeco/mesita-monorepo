// The deciding half of the contract-drops guard (MESITA-5427), pure like the
// parsing half in contract-drops.ts. decide() fails the destructive statements
// the base tree's non-test function code still uses; render() turns the result
// into the CLI's text. Rule: supabase/CLAUDE.md#contract-drops.

import type { Destructive, Exemption } from "./contract-drops.ts";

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

interface DecideInput {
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
