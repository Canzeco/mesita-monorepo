# Lifecycles

Two lifecycles under the constitution in [README.md](README.md). **SADLC** (Software Agentic Development Life Cycle) governs changes to the repo, `Canzeco/mesita-monorepo`, `rules/` included. **KADLC** (Knowledge Agentic Development Life Cycle) governs `docs/`: what a Doc is and how it is written. A Docs change is a repo change, so it ships through SADLC.

# SADLC

## Stages

`Plan → Isolate → Build → Test → Review → Merge → Deploy → Close`. The commands are the loop in Rules §0; this section says what each stage owes.

1. **Plan** — Linear issue, its Domain in the header line and the label, footprint = paths / schema / EF names. Pick the highest-priority unblocked issue whose footprint overlaps no live claim.
2. **Isolate** — `deno task start MESITA-<id> <slug>` (an alias of `deno task worktree add`) claims the checkout you launched in when it is a cloud clone or an unclaimed desktop launch worktree, and otherwise files a workspace in `../worktrees/<platform>/`, one folder per code surface, named by the claim's platform token; `--adopt <path>` names another registered checkout. A cloud clone whose claim's PR merged and whose tree is clean is released by the next `start`, with no hand `leave`. Enter the printed path, set In Progress, paste the printed claim line, then re-read the issue's comments: an earlier claim wins. One code issue = one workspace = one squash PR (I-3).
3. **Build** — read the footprint's Docs first, and rewrite the `docs/` files the change touches in the same PR (I-8, KADLC below). A change to a subsystem drawn in `diagrams/` (place, reservation, visit, voucher, bid, referral) updates its diagram in the same PR (Pato, 2026-12-15, MESITA-7120). An invariant that is really a Rule goes in `rules/`, with its gate in the same PR, never into Docs. Schema is repo-first: a migration file, applied by the merge; mirror any other cloud change into `supabase/` the same session (I-5). There is only production, so unfinished work ships dark behind a feature flag: a key of `app_config.feature_flags`, declared in `FLAGS` (`_shared/core/flags.ts`) and read on the server by `flagOn`, off unless the stored value is `true`. It is switched by a migration on `app_config.feature_flags`, read at the next request (the Admin console's Flags page left, MESITA-6253); a client never decides, an Edge Function hands it the answer. A follow-up issue removes the flag once its feature is on for good. It extends `money_config`'s kill switches.
4. **Test** — **MVP rule (Pato, 2026-10-21, MESITA-2600):** write a test only for money, auth, data loss (live config saves and unwanted writes count), legal, or a runtime crash a build cannot catch; never for UI layout, copy, CSS classes or route lists, and never copy a nearby pin. A money change merges with its test. CI runs the suites; run one package's tests locally only when you changed its logic. **A check that runs on a PR is required, or it is deleted.** The required set is the names in `.github/required-checks.json`, mirrored into the `main-protection` ruleset. Every workflow behind a required check runs on every PR; outside `closes.yml` a `changes` job decides which checks have work; a check with nothing in scope reports SKIPPED, which merges. pgTAP has its own `schema` filter (migrations, `supabase/supabase/tests/`, `config.toml`, `seed.sql`, `.github/workflows/supabase.yml`); pushes to `main` touching `supabase/**` or `.github/workflows/supabase.yml` run it, as does the nightly run. pgTAP red on `main` or nightly → P0 issue: find the merge (`gh run list -w "supabase CI" --branch main`), revert it or fix forward, re-run (`gh workflow run supabase.yml --ref main`); `needs-human` after two failed re-runs. `gh workflow run supabase.yml --ref <branch>` runs pgTAP on a PR outside the filter, cited in the PR; advisory, and red means fix before merge. `deno task test:rules` pins the gating pattern and that each required name is exactly one job; the weekly `pipeline-audit.yml` compares the file with the live ruleset.
5. **Review** — CI is the minimum. Independent review when practical. Self-merge is allowed when reversible.
6. **Merge** — the body carries `Closes MESITA-<id>` and a `Docs:` line: the `docs/` files the PR rewrote, or `none — <why>`, a clause of at least four words, when no product knowledge changed. `deno task worktree pr` composes both, reading the Docs line off the diff (`--docs none:<why>` when the branch changed no Doc), and `closes.yml` requires both. A PR changing one Business surface only also carries a `Business:` line (`--business none:<why>` or `MESITA-<id>`, Rules §2). A PR that changes code or tables behind a drawn lifecycle changes its file in `diagrams/`, or carries `Diagrams: none — <why>` (`--diagrams none:<why>`) when no state, arrow or rule drawn there moved; `closes.yml` holds the map from code to diagram and refuses the rest. `deno task land` (same flags) is the whole stage in one command: push, `worktree pr`, ready, wait for every required check on the head (the latest run of each name; a cancelled duplicate is re-run once), squash merge over REST, then `leave`. Red stops it with the failing names; a rerun picks up where it stopped. Never push to `main`: the ruleset is squash-only, no force-push, no deletion, no bypass.
7. **Deploy** — there is only production: web, EFs and schema deploy from `main`. Vercel builds only `main`, each app whose files changed; preview deployments are off, and deleting `"**": false` from `git.deploymentEnabled` in each `apps/<app>/vercel.json` switches them back on. Supabase's GitHub integration applies new migrations and deploys every function in `config.toml` on each merge; its check stays green when the API fails. `supabase-deploy.yml`'s `deploy proof` job lists what each push redeployed, red when a declared function is missing or a changed one stale; it also deletes a cloud function 3 days after its folder leaves `main`, at most 5 per run. Never apply a migration ahead of its PR; `supabase db push --linked` from `supabase/` only repairs a failed integration run. Verify by observed state (I-9): Vercel READY on `main`, DB effects, `get_edge_function`. `deploy-watch.yml` reads the Postgres and Edge Function logs every 15 minutes and opens an issue on a missing column, table or function. Rollback: a revert PR on `main` redeploys web and EFs; schema is forward-only (a new migration, never an edited shipped file) and additive first: a migration drops, renames or tightens only what `main`'s functions no longer use (`deno task contract-drops` checks); Vercel's instant rollback is a stopgap until the revert lands.
8. **Close** — `deno task land` already cleared the claim (`leave`); Linear Done through `Closes`. A workspace whose PR merged, clean and with no process inside it, is removed by the next `boot` or `sweep --apply` with no wait; `deno task worktree remove MESITA-<id>` from a lobby does it at once. `git worktree lock --reason …` (not ours) shields a workspace kept across days: work no merged PR proves is removed only when landed, clean, unlocked and idle 24h and keeps deleted branches under `refs/swept/<date>/` for 30 days. `repair-lobby` (run by `boot` and `sweep` too) resets the shared checkout to `origin/main` and moves each folder under `apps/` or `packages/` that `origin/main` lacks and git tracks no file in (a deleted app's `node_modules`, `.next`, `.env.local`) to `~/.Trash/<name>-<date>`, never `rm`; a folder holding a worktree is kept, and with no Trash it only reports.

## Handoff

Residue a session cannot land: `handoff:` naming branch, PR, and what is left. Stale 24h: `takeover:` (I-6): a clean stale workspace is removed and its branch re-added under the new claim, a dirty one becomes `handoff:` residue. A harness gate blocking a deploy is a batched `deploy:` step, not `needs-human` unless the action is irreversible money or a secret; do everything up to it, hand off only that action.

## Adapters (replaceable — not the protocol)

One row per interface per Environment; a row states Isolation (how I-3/I-4 are met and which preflight adapter fires; the git pre-commit hook is the floor everywhere) · PR (I-2) · Ledger (I-1/I-6; Domain is a Linear label, PICK uses `list_issues label=`). Knowledge needs no column: every checkout carries `rules/` and `docs/`, and a chat interface reads them on GitHub. Product changes edit a row, never the stages. **Redeye** (mode 6, Rules §0) overlays every row; `rules/redeye.md` is its protocol.

**The contract** an interface meets to earn a row: (1) a registered fleet worktree, or a fresh clone on a non-`main` branch · (2) `bash`, `git`, and `gh` or a token with push rights · (3) deno installable (`session-start` does it) · (4) self-declaration through `MESITA_PLATFORM` (+ `MESITA_SESSION` in cloud; `--platform` wins; an unknown well-formed token branches under `agent/`) · (5) an authenticated Linear write channel, or a Work-agent relay · (6) a hook point that runs `preflight.sh session-start`.

| Adapter | Isolation | PR | Ledger (Domain label) |
|---|---|---|---|
| Claude Code desktop | each session launches in `.claude/worktrees/<name>`; `start` claims it where it stands (or files one: EnterWorktree, once per session; a second is refused); `land` merges and clears it, boot sweeps it | `land` | Linear MCP, gh |
| Claude Code cloud | `start` claims the clone (never a nested worktree; a detached HEAD gets a branch); `land` parks it on `origin/main`, and a merged claim never blocks the next `start` | `land` (REST throughout; adopts the harness draft) | connectors |
| Cowork / ChatGPT / Claude chat | no repo checkout | none | Linear |

## Still-procedural gotchas (not yet gates)

Symptom → cause → fix. A row that becomes a gate leaves.

- pnpm ignores `package.json#overrides` → overrides live in `pnpm-workspace.yaml`.
- A merge's integration run re-applies a migration, or fails on it → someone MCP-applied it ahead of the PR, which stamps a server version ≠ the filename → before merge, rename the file to the stamped version.
- Inside an entered worktree, Bash refuses git at other paths → fleet commands run from the lobby.
- The integration run or `db push` aborts on remote versions with no local file → another session applied cloud-side first → land the missing files under the cloud's exact versions; never `migration repair --status reverted` (it marks real work reverted).
- A renamed table, column or enum breaks a function at first call → PL/pgSQL bodies are text → the rename migration rebuilds every public body naming the old identifier (from live `pg_get_functiondef`); doctor 3.3 sweeps EXECUTE strings, `LANGUAGE sql` and `cron.job.command`.
- A PR sits BLOCKED with every required check green → a cancelled duplicate run under a required name (open then ready fires `closes.yml` twice) → `land` re-runs it once; by hand `gh run rerun <cancelled-run-id>`; never `--admin` or `--auto`.
- A workspace sits on another issue's branch → the hook refuses its writes → `git switch <its own claim's branch>` is always let through; the other issue gets its own `start`.

## When in doubt

| Situation | Action |
|---|---|
| Your change touches an EF or table another claim touches | serialize through the ledger; never race a deploy (I-5) |
| Second issue mid-session | Isolate again; never a branch switch in a claimed workspace (I-3) |
| No Linear connector at boot | pushed branch plus PR with `Closes`; `handoff:` names the residue (I-7) |
| Out-of-scope thing spotted | new issue, never an extra commit (I-9) |

## Fan-out

Three or more parallel units → child issues with blocked-by wiring, each in its own workspace, at most eight, footprints disjoint; each child lands itself with `deno task land`. Under Redeye the conductor plans the whole queue, unrelated issues included: `deno task redeye-tree` gives the order and the waves, up to six builders run at once, and each lands its own PR; the conductor verifies. A small cross-package change is one issue.

# KADLC

A **Doc** explains how a domain works now. It is not law (Rules beat it). It is not history (git and Linear hold history). A doc that lags code is drift to fix, never a reason to code against.

## Where

`docs/<domain>/<topic>.md`: folder = domain, file = topic, nothing deeper. Each domain's `README.md` is its index; `docs/README.md` is the index of domains. The domains are the `DOCS_DOMAINS` list in `scripts/sync-rules.ts`; Pato owns that list, and a new domain is his call. A file stays under 2,000 words: over it, split it by topic in the same folder. The files that arrived from Notion larger than that are the `DOC_OVERSIZE` rows, each a debt to split; a row is deleted when its file is split and never raised. Files are small on purpose: many PRs merge a day and each rewrites the Docs it touched, so two PRs must rarely meet in one file. `sync-rules --check` refuses any other shape. Core (business and vision) stays in Notion; it is not Docs. The Notion Docs pages are retired and never fetched.

## Stages

`Discover → Draft → Review → Merge → Use`

1. **Discover** — shipped code, live console, or Linear. On contradiction, shipped code wins, then the Doc is rewritten.
2. **Draft** — rewrite the file (or the whole section) in present tense. Do not append amendment trails; a date or issue id appears only when it IS the fact, and a dead subsystem keeps one dated tombstone line so nobody rebuilds it. A new topic is a new file and a line in the domain's `README.md`.
3. **Review** — the PR's checks hold the shape. A Docs rewrite that rides a code change is reviewed with it.
4. **Merge** — a rewrite that rides a code change lands in that PR (SADLC Build). A Docs-only change is its own issue, workspace and PR. Either way the PR's `Docs:` line names the files.
5. **Use** — every code change reads the matching Docs before writing (I-8). Doctor 1.5 catches Docs-vs-code lag.

## Console

Live tunables are documented by the admin console. Docs get one conceptual paragraph, no copied numbers.

## Executors

Code agents write Docs, in a claimed workspace like any repo write. Work agents (Cowork, ChatGPT, Claude chat) read `docs/` on GitHub; a Docs change they want is a Linear issue a Code agent ships.

## Memory

An agent's local memory (Claude Code auto-memory, project memory files) is a cache of Rules and Docs, never a second truth. When it disagrees with them, Rules and Docs win and the memory entry is corrected the same session.
