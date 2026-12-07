# Lifecycles

Two lifecycles under the constitution in [README.md](README.md). **SADLC** (Software Agentic Development Life Cycle) governs changes to the repo, `Canzeco/mesita-monorepo`, `rules/` included. **KADLC** (Knowledge Agentic Development Life Cycle) governs changes to Docs.

# SADLC

## Stages

`Plan → Isolate → Build → Test → Review → Merge → Deploy → Mirror → Close`. The commands are the loop in Rules §0; this section says what each stage owes.

1. **Plan** — Linear issue, Domain=`Code` (the header line and the label), footprint = paths / schema / EF names. Pick the highest-priority unblocked issue whose footprint overlaps no live claim.
2. **Isolate** — `deno task worktree add` files the workspace in `../worktrees/<platform>/`, one folder per code surface, named by the claim's platform token. `--adopt .` claims the checkout you launched in (a desktop launch worktree, a Cursor worktree, a cloud clone). Enter that path, set In Progress, paste the printed claim line, then re-read the issue's comments: an earlier claim wins. One code issue = one workspace = one squash PR (I-3).
3. **Build** — read the footprint's Docs pages first (I-8). Schema is repo-first: a migration file, applied by the merge; mirror any other cloud change into `supabase/` the same session (I-5). There is only production, so unfinished work ships dark behind a feature flag: a key of `app_config.feature_flags`, declared in `FLAGS` (`_shared/core/flags.ts`) and read on the server by `flagOn`, off unless the stored value is `true`. Pato flips it in the Admin console's `flags` section; a client never decides, an Edge Function hands it the answer. A follow-up issue removes the flag once its feature is on for good. It extends `money_config`'s kill switches.
4. **Test** — **MVP rule (Pato, 2026-10-21, MESITA-2600):** write a test only for money, auth, data loss (live config saves and unwanted writes count), legal, or a runtime crash a build cannot catch; never for UI layout, copy, CSS classes or route lists, and never copy a nearby pin. A money change merges with its test. CI runs the suites; run one package's tests locally only when you changed its logic. **A check that runs on a PR is required, or it is deleted.** The required set is the names in `.github/required-checks.json`, mirrored into the `main-protection` ruleset. Every workflow behind a required check runs on every PR; outside `closes.yml` a `changes` job decides which checks have work; a check with nothing in scope reports SKIPPED, which merges. pgTAP has its own `schema` filter (migrations, `supabase/supabase/tests/`, `config.toml`, `seed.sql`, `.github/workflows/supabase.yml`); pushes to `main` touching `supabase/**` or `.github/workflows/supabase.yml` run it, as does the nightly run. pgTAP red on `main` or nightly → P0 issue: find the merge (`gh run list -w "supabase CI" --branch main`), revert it or fix forward, re-run (`gh workflow run supabase.yml --ref main`); `needs-human` after two failed re-runs. `gh workflow run supabase.yml --ref <branch>` runs pgTAP on a PR outside the filter, cited in the PR; advisory, and red means fix before merge. `deno task test:rules` pins the gating pattern and that each required name is exactly one job; the weekly `pipeline-audit.yml` compares the file with the live ruleset.
5. **Review** — CI is the minimum. Independent review when practical. Self-merge is allowed when reversible.
6. **Merge** — the body carries `Closes MESITA-<id>` and a `Docs:` line: the Docs page(s) the footprint touched, `none — <why>` when no product knowledge changed, or `handoff notion:<id>` when a Work agent must rewrite it. `deno task worktree pr` composes both from the claim (`--docs` when the footprint names no page) and `closes.yml` requires both. Merge the moment every required check passes. Never push to `main`: the ruleset is squash-only, no force-push, no deletion, no bypass.
7. **Deploy** — there is only production: web, EFs and schema deploy from `main`. Vercel builds only `main`, each app whose files changed; preview deployments are off, and deleting `"**": false` from `git.deploymentEnabled` in each `apps/<app>/vercel.json` switches them back on. Supabase's GitHub integration applies new migrations and deploys every function in `config.toml` on each merge; its check stays green when the API fails. `supabase-deploy.yml`'s `deploy proof` job lists what each push redeployed, red when a declared function is missing or a changed one stale; it also deletes a cloud function 3 days after its folder leaves `main`, at most 5 per run. Never apply a migration ahead of its PR; `supabase db push --linked` from `supabase/` only repairs a failed integration run. Verify by observed state (I-9): Vercel READY on `main`, DB effects, `get_edge_function`. `deploy-watch.yml` reads the Postgres and Edge Function logs every 15 minutes and opens an issue on a missing column, table or function. Rollback: a revert PR on `main` redeploys web and EFs; schema is forward-only (a new migration, never an edited shipped file) and additive first: a migration drops, renames or tightens only what `main`'s functions no longer use (`deno task contract-drops` checks); Vercel's instant rollback is a stopgap until the revert lands.
8. **Mirror** — rewrite the Docs page(s) the footprint touched, same session (KADLC). An invariant that is really a Rule goes in `rules/`, with its gate in the same PR if boot or a gate must change, never into Docs.
9. **Close** — `deno task worktree remove MESITA-<id>` from a lobby (`leave` keeps a launch worktree). Linear Done through `Closes`. `git worktree lock --reason …` shields a workspace kept across days: the sweep removes only landed, clean, unlocked workspaces idle 24h and keeps deleted branches under `refs/swept/<date>/` for 30 days.

## Handoff

Residue a session cannot land: `handoff:` naming branch, PR, and what is left. Stale 24h: `takeover:` (I-6): a clean stale workspace is removed and its branch re-added under the new claim, a dirty one becomes `handoff:` residue. A harness gate blocking a deploy is a batched `deploy:` step, not `needs-human` unless the action is irreversible money or a secret; do everything up to it, hand off only that action.

## Adapters (replaceable — not the protocol)

One row per interface per Environment; a row states Isolation (how I-3/I-4 are met and which preflight adapter fires; the git pre-commit hook is the floor everywhere) · PR (I-2) · Ledger (I-1/I-6; Domain is a Linear label, PICK uses `list_issues label=`) · Knowledge (I-8; none → the issue carries the excerpt, Docs writes by `handoff:`). Product changes edit a row, never the stages. **Redeye** (mode 6, Rules §0) overlays every row; `rules/redeye.md` is its protocol.

**The contract** an interface meets to earn a row: (1) a registered fleet worktree, or a fresh clone on a non-`main` branch · (2) `bash`, `git`, and `gh` or a token with push rights · (3) deno installable (`session-start` does it) · (4) self-declaration through `MESITA_PLATFORM` (+ `MESITA_SESSION` in cloud; `--platform` wins; an unknown well-formed token branches under `agent/`) · (5) an authenticated Linear write channel, or a Work-agent relay · (6) a hook point that runs `preflight.sh session-start`.

| Adapter | Isolation | PR | Ledger (Domain label) | Knowledge |
|---|---|---|---|---|
| Claude Code desktop | each session launches in `.claude/worktrees/<name>`; `add --adopt .` claims it where it stands (or `add`, then EnterWorktree, once per session; a second is refused); after the squash, `leave` from the launch worktree | you open it | Linear MCP, gh | Notion MCP |
| Claude Code cloud | `add --adopt .` on the clone (never a nested worktree) | adopt the draft on first push; `gh pr ready` | connectors | Notion connector |
| Cursor local | open a script-made fleet worktree as the root (the shell hook judges the root); fallback: Cursor's own worktree mode (Agent, never Plan), then `--adopt .` | you open it | Linear plugin | Notion MCP if present; without it code still ships and Notion writes go `handoff:` to a Work agent |
| Cursor cloud | `MESITA_PLATFORM=cursor-cloud`, `--adopt .` | push + PR with `Closes` | Linear MCP | none today → Ops-class if the issue needs Notion writes |
| Codex CLI | worktree add (`.codex/config.toml` sets `MESITA_PLATFORM=codex`, so it files under `worktrees/codex/`), then `cd` | you open it | MCP, else `[MESITA-x]` in the PR title | Notion MCP |
| Cowork / ChatGPT / Claude chat | no repo checkout | none | Linear | Notion |

## Still-procedural gotchas (not yet gates)

Symptom → cause → fix. A row that becomes a gate leaves.

- pnpm ignores `package.json#overrides` → overrides live in `pnpm-workspace.yaml`.
- A merge's integration run re-applies a migration, or fails on it → someone MCP-applied it ahead of the PR, which stamps a server version ≠ the filename → before merge, rename the file to the stamped version.
- Inside an entered worktree, Bash refuses git at other paths → fleet commands run from the lobby.
- The integration run or `db push` aborts on remote versions with no local file → another session applied cloud-side first → land the missing files under the cloud's exact versions; never `migration repair --status reverted` (it marks real work reverted).
- A renamed table, column or enum breaks a function at first call → PL/pgSQL bodies are text → the rename migration rebuilds every public body naming the old identifier (from live `pg_get_functiondef`); doctor 3.3 sweeps EXECUTE strings, `LANGUAGE sql` and `cron.job.command`.
- A PR sits BLOCKED with every required check green → a cancelled duplicate run under a required name (open then ready fires `closes.yml` twice) → `gh run rerun <cancelled-run-id>`; never `--admin` or `--auto`.

## When in doubt

| Situation | Action |
|---|---|
| Your change touches an EF or table another claim touches | serialize through the ledger; never race a deploy (I-5) |
| Second issue mid-session | Isolate again; never a branch switch in a claimed workspace (I-3) |
| No Linear connector at boot | pushed branch plus PR with `Closes`; `handoff:` names the residue (I-7) |
| Out-of-scope thing spotted | new issue, never an extra commit (I-9) |

## Fan-out

Three or more parallel units → child issues with blocked-by wiring, each in its own workspace, at most five; the parent merges. A small cross-package change is one issue.

# KADLC

A **Doc** explains how a domain works now. It is not law (Rules beat it). It is not history (git and Linear hold history). A doc that lags code is drift to fix, never a reason to code against. Code changes that require a Docs rewrite run this lifecycle's Integrate after SADLC.

**Fetch rule:** the Docs tree **is** the knowledge source of truth — fetch it (I-8). It lives in Notion until MESITA-6286 moves it to `docs/`. The retired Notion law pages are never fetched.

## Stages

`Discover → Draft → Review → Publish → Use → Close`

1. **Discover** — shipped code, live console, or Linear. Record the issue and its claim (`footprint=notion:<id>`, no workspace) before the first write. On contradiction, shipped code wins, then the Doc is rewritten.
2. **Draft** — rewrite the page (or the whole section) in present tense. Do not append amendment trails; a date or issue id appears only when it IS the fact, and a dead subsystem keeps one dated tombstone line so nobody rebuilds it.
3. **Review** — another work agent when the change is not a same-session SADLC mirror. Pato owns the tree shape: one level, one page per domain. Do not add a domain page unless Pato says so.
4. **Publish** — the page is current.
5. **Use** — every code change reads the matching Docs page before writing (I-8).
6. **Close** — Linear Done. Doctor 1.5 catches page-vs-code lag.

## Domains

Apps, Atlas, Create · Enrich · Edit, Discovery, Identity, Social, Reservations, Credits, Partners, Tickets, Events, Vocabulary, Design and Functions, in the Docs index's order. Functions stays empty on purpose: each Edge Function's header comment is its description. The Second Stage pages (Rewards, Visits, Orders, Checkout) are one tombstone line each.

## Console

Live tunables are documented by the admin console. Docs get one conceptual paragraph, no copied numbers.

## Executors

Work agents run KADLC from a chat interface with a Notion connector (Cowork, ChatGPT, Claude chat). The code agent who ships runs Mirror inside its code claim. An executor without Docs access gets the paragraph it needs quoted in the issue and hands the Docs write off with `handoff:`. Restructure of the Docs tree is Pato.

## Mixed

Code + Docs is the common Mixed issue: SADLC Integrate, then KADLC Integrate, then Done.

## Claim

`claimed platform=<token> host=<hash|cowork|chatgpt|claude> branch=none worktree=none footprint=notion:<page-id>`. A chat host (`cowork`, `chatgpt`, `claude`) is allowed without a machine hash.

A Docs rewrite that is only the Mirror step of an already-claimed code issue does not need a second claim. The code claim's footprint already named the domain.

## Memory

An agent's local memory (Claude Code auto-memory, project memory files) is a cache of Rules and Docs, never a second truth. When it disagrees with them, Rules and Docs win and the memory entry is corrected the same session.
