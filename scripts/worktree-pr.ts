// The fleet tool, `pr`: the PR and its body's lines. The commands and their rules:
// worktree.ts.

import {
  DRAFT_POLL_MS,
  DRAFT_WAIT_MS,
  type Env,
  gitOk,
  issueFromBranch,
  mainWorktree,
  realpath,
  showPath,
  worktreeConfig,
  WtError,
} from "./worktree-core.ts";
import { createPr, editPrBody, openPrsByHead } from "./worktree-github.ts";

// ── pr (SHIP) ───────────────────────────────────────────────────────────────

export function withCloses(body: string, id: string): string {
  return new RegExp(`Closes ${id}\\b`).test(body)
    ? body
    : `Closes ${id}\n\n${body}`.trim();
}

/** A path under docs/: a file (`docs/credits/pay.md`), a domain folder (`docs/credits/`) or the tree (`docs/`). */
const DOCS_PATH_RE = /^docs\/[A-Za-z0-9._/-]*$/;
/** Past this many changed files the line names their domain folders instead, so it stays one readable line. */
export const DOCS_LINE_MAX_FILES = 6;

/** The Docs line's paths for the docs/ files a branch changed: the files, or their domain folders when there are many. */
export function docsPathsFrom(changed: string[]): string[] {
  const files = [
    ...new Set(
      changed.map((s) => s.trim()).filter((s) => s.startsWith("docs/")),
    ),
  ].sort();
  if (files.length <= DOCS_LINE_MAX_FILES) return files;
  return [
    ...new Set(
      files.map((f) =>
        f.split("/").length > 2 ? `docs/${f.split("/")[1]}/` : f
      ),
    ),
  ].sort();
}

/** closes.yml's floor for a `Docs: none — <why>` reason (MESITA-6534): "none — wallet" is no reason. */
export const DOCS_REASON_MIN_WORDS = 4;

/**
 * I-8 made observable: the PR body names the docs/ files the change rewrote, or says `none — <why>`
 * when no product knowledge changed. closes.yml requires the line. Default: the docs/ files this
 * branch changed against origin/main, so the line is read off the diff; when it changed none, the
 * author has to say so with --docs, so a PR never carries an unthinking `none` (MESITA-6286).
 */
export function docsLineFrom(changedDocs: string[], docs?: string): string {
  if (docs !== undefined) {
    const d = docs.trim();
    const paths = d.split(",").map((s) => s.trim()).filter(Boolean);
    if (paths.length && paths.every((s) => DOCS_PATH_RE.test(s))) {
      return `Docs: ${paths.join(",")}`;
    }
    const none = d.match(/^none\s*[:—-]\s*(.+)$/);
    // Words split on ASCII whitespace only, as closes.yml's [[:space:]] does: a no-break
    // space joins two words there, so it joins them here too.
    if (
      none &&
      none[1].trim().split(/[ \t\n\r\f\v]+/).length < DOCS_REASON_MIN_WORDS
    ) {
      throw new WtError(
        "DOCS REASON TOO SHORT",
        d,
        `a none reason is one clause of at least ${DOCS_REASON_MIN_WORDS} words, and closes.yml refuses a shorter one`,
        "pass --docs none:<why no product knowledge changed>, e.g. none:tooling only, no product behaviour changed",
        "I-8",
      );
    }
    if (none) return `Docs: none — ${none[1].trim()}`;
    throw new WtError(
      "INVALID DOCS",
      d,
      "the Docs line is docs/<path>[,…] or none:<why>",
      "pass --docs with one of those shapes",
      "I-8",
    );
  }
  const paths = docsPathsFrom(changedDocs);
  if (paths.length) return `Docs: ${paths.join(",")}`;
  throw new WtError(
    "NO DOCS LINE",
    "no file under docs/ changed",
    "I-8 asks which Docs were read and rewritten, and this branch rewrote none",
    "rewrite the docs/ files the change touched and rerun, or rerun with --docs none:<why> (no product knowledge changed)",
    "I-8",
  );
}

/**
 * MESITA-5108's twin rule, made observable the same way --docs is: `--mobile none:<why>` says the
 * PR needs no phone twin, and closes.yml's mobile-twin job requires this exact line when a watched
 * web look path changed with nothing under apps/mobile. Unlike --docs it has no default and
 * no required/empty case: most PRs touch neither side of the rule, so the flag stays optional here —
 * the CI job, not this script, decides whether a PR actually needed one.
 */
export function mobileLineFrom(mobile?: string): string | undefined {
  if (mobile === undefined) return undefined;
  const d = mobile.trim();
  const none = d.match(/^none\s*[:—-]\s*(.+)$/);
  if (none) return `Mobile: none — ${none[1].trim()}`;
  throw new WtError(
    "INVALID MOBILE",
    d,
    "the Mobile line is none:<why> — it says why this look change needs no phone twin",
    "pass --mobile none:<why>, or touch apps/mobile with the matching change instead",
    "I-8",
  );
}

/**
 * The Business twin (Rules §2, MESITA-6640; checked by closes.yml since MESITA-6845, again since MESITA-7579;
 * the flag back since MESITA-7608): a PR that changes one Business surface (apps/mobile/business/src/app or
 * src/features and the shared Business side menu, or apps/web-business/src) and not the other says why, `--business none:<why>`, or names the issue carrying the twin,
 * `--business MESITA-<id>`. Optional like --mobile: the CI step decides whether the PR needed it.
 */
export function businessLineFrom(business?: string): string | undefined {
  if (business === undefined) return undefined;
  const d = business.trim();
  const issue = d.match(/^(MESITA-\d+)$/i);
  if (issue) return `Business: ${issue[1].toUpperCase()}`;
  const none = d.match(/^none\s*[:—-]\s*(.+)$/);
  if (none && none[1].trim().split(/\s+/).length >= 4) {
    return `Business: none — ${none[1].trim()}`;
  }
  throw new WtError(
    "INVALID BUSINESS",
    d,
    "the Business line is none:<why> (at least four words) or MESITA-<id>, the issue that carries the other surface's twin",
    "pass --business none:<why> or --business MESITA-<id>, or make the same change on the other Business surface",
    "I-8",
  );
}

/**
 * The diagrams (Rules lifecycle.md, Build; checked by closes.yml, MESITA-7120): a PR that changes code
 * behind a lifecycle drawn in docs/diagrams/ redraws it, or says why nothing drawn moved,
 * `--diagrams none:<why>`. Optional like --mobile: the CI step decides whether the PR needed it.
 */
export function diagramsLineFrom(diagrams?: string): string | undefined {
  if (diagrams === undefined) return undefined;
  const d = diagrams.trim();
  const none = d.match(/^none\s*[:—-]\s*(.+)$/);
  if (none && none[1].trim().split(/\s+/).length >= 4) {
    return `Diagrams: none — ${none[1].trim()}`;
  }
  throw new WtError(
    "INVALID DIAGRAMS",
    d,
    "the Diagrams line is none:<why> (at least four words): why no state, arrow or rule drawn in docs/diagrams/ moved",
    "pass --diagrams none:<why>, or update the lifecycle's file in docs/diagrams/ in this PR",
    "I-8",
  );
}

/** Closes, Docs and (when given) Mobile, Business and Diagrams, added when absent; an existing line is the author's and stays. */
export function withJoin(
  body: string,
  id: string,
  docsLine: string,
  mobileLine?: string,
  businessLine?: string,
  diagramsLine?: string,
): string {
  const closed = withCloses(body, id);
  const withDocs = /^Docs: /m.test(closed)
    ? closed
    : `${closed.split("\n")[0]}\n${docsLine}\n${
      closed.split("\n").slice(1).join("\n")
    }`.trim();
  const lines = withDocs.split("\n");
  const after = (line: string) => {
    const at = lines.findIndex((l) =>
      l.startsWith("Docs: ") || l.startsWith("Mobile: ")
    );
    const last = lines.reduce(
      (n, l, i) => (l.startsWith("Docs: ") || l.startsWith("Mobile: ") ? i : n),
      at,
    );
    lines.splice(last + 1, 0, line);
  };
  if (mobileLine !== undefined && !/^Mobile: /m.test(withDocs)) {
    after(mobileLine);
  }
  if (businessLine !== undefined && !/^Business: /m.test(withDocs)) {
    after(businessLine);
  }
  if (diagramsLine !== undefined && !/^Diagrams: /m.test(withDocs)) {
    after(diagramsLine);
  }
  return lines.join("\n").trim();
}

export async function pr(
  env: Env,
  opts: {
    docs?: string;
    mobile?: string;
    business?: string;
    diagrams?: string;
  } = {},
): Promise<string[]> {
  const { main } = await mainWorktree(env);
  const cwd = await realpath(env.cwd);
  const branch = (await gitOk(env, cwd, "rev-parse", "--abbrev-ref", "HEAD"))
    .trim();
  const issue = await worktreeConfig(env, cwd, "mesita.issue") ??
    issueFromBranch(branch);
  if (!issue) {
    throw new WtError(
      "NO ISSUE",
      showPath(main, cwd) || ".",
      "this checkout is not a workspace",
      "deno task worktree add MESITA-<id>, or --adopt this path",
      "I-3",
    );
  }
  const changedDocs = await env.runner("git", [
    "diff",
    "--name-only",
    "origin/main...HEAD",
    "--",
    "docs/",
  ], { cwd });
  const docsLine = docsLineFrom(
    changedDocs.code === 0 ? changedDocs.stdout.split("\n") : [],
    opts.docs,
  );
  const mobileLine = mobileLineFrom(opts.mobile);
  const businessLine = businessLineFrom(opts.business);
  const diagramsLine = diagramsLineFrom(opts.diagrams);
  let open = await openPrsByHead(env, cwd, branch);
  if (open.length === 0 && env.cloud && branch.startsWith("claude/")) {
    // Claude Code's cloud harness opens a draft PR for its own branch: wait for it, so pr adopts
    // that one instead of opening a second. Nothing opens one locally, so nothing waits there.
    // Bounded by attempts, not the wall clock: an injected instant sleeper must not spin.
    const attempts = Math.ceil(DRAFT_WAIT_MS / DRAFT_POLL_MS);
    for (let i = 0; i < attempts && open.length === 0; i++) {
      await env.sleep(DRAFT_POLL_MS);
      open = await openPrsByHead(env, cwd, branch).catch(() => []);
    }
  }
  const summary = `Closes ${issue}, ${docsLine}${
    mobileLine ? `, and ${mobileLine}` : ""
  }${businessLine ? `, and ${businessLine}` : ""}${
    diagramsLine ? `, and ${diagramsLine}` : ""
  }`;
  if (open.length > 0) {
    const p = open[0];
    const body = withJoin(
      p.body ?? "",
      issue,
      docsLine,
      mobileLine,
      businessLine,
      diagramsLine,
    );
    if (body !== (p.body ?? "")) await editPrBody(env, cwd, p.number, body);
    return [
      `adopted PR #${p.number} on ${branch}${
        p.isDraft ? " (draft: run gh pr ready before merging)" : ""
      }; body carries ${summary}`,
    ];
  }
  // The title is the squash commit's subject. After `git merge origin/main` the tip is the merge, and plain
  // `--no-merges` would name main's newest commit when that is newer than ours: only origin/main..HEAD is ours.
  const subject = (await gitOk(
    env,
    cwd,
    "log",
    "-1",
    "--no-merges",
    "--format=%s",
    "origin/main..HEAD",
  )).trim() || issue;
  const url = await createPr(env, cwd, {
    branch,
    title: subject,
    body: withJoin(
      "",
      issue,
      docsLine,
      mobileLine,
      businessLine,
      diagramsLine,
    ),
  });
  return [`opened ${url} on ${branch}; body carries ${summary}`];
}
