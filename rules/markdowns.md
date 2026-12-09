# Markdowns

Every markdown file the repo may hold, and who reads it. Four kinds: the law (`rules/`), the knowledge (`docs/`), boot cards (§0, package law and platform pointers, generated wherever a generator exists) and tooling. A card is never knowledge (that is Docs); it is how an agent or a human on GitHub boots in one read. Every file names its reader. Redundancy across cards is accepted; knowledge in a card is not.

## The families

- **Law** — `rules/README.md`, `rules/lifecycle.md` and this file.
- **Docs** — `docs/<domain>/<topic>.md`, the knowledge (KADLC in `rules/lifecycle.md`).
- **Boot cards** — §0 and package law for coding agents (`CLAUDE.md`, `AGENTS.md`, package pairs, `autonomy.mdc`, `rules/redeye.md`).
- **Chat cards** — pasted into a chat project's Instructions box (`rules/chat-instructions.md`).
- **GitHub cards** — what a human sees on the public repo (README, SECURITY, CONTRIBUTING, the PR template); one paragraph and pointers.
- **Skills** — procedures, not law (`.claude/skills/`).
- **Seed configs** — JSON that sets up an agent's checkout: `.cursor/worktrees.json` and `.cursor/environment.json` seed `.worktreeinclude` their own way; `.cursor/hooks.json` runs `preflight.sh` on Cursor's shell commands.

## What exists

| File | Reader | Carries | Budget | Made |
|---|---|---|---|---|
| `rules/README.md` | every agent; `sync-rules` reads §0 | the constitution: §0 Boot, §1 Protocol, §2 Constraints, §3 Transition, §4 Map | §0 700; the file its `RULES_BUDGETS` row | hand |
| `rules/lifecycle.md` | every agent | SADLC and KADLC: stages, adapters, gotchas | its `RULES_BUDGETS` row | hand |
| `rules/markdowns.md` | whoever adds or changes a markdown file | this list and the law below | its `RULES_BUDGETS` row | hand |
| `docs/README.md`, `docs/<domain>/README.md`, `docs/<domain>/<topic>.md` | every agent before it writes code (I-8); humans | how a domain works now; the READMEs are indexes | 2,000 a file | hand |
| root `CLAUDE.md` | Claude Code | generated §0 block plus a hand tail: packages, deploys, CI, the MVP test rule, workspaces | tail: the `root` row of `TARGETS` | generated + hand |
| root `AGENTS.md` | Cursor, Codex | byte-identical twin of `CLAUDE.md`; never a `CODEX.md` | — | generated |
| each package's `CLAUDE.md` and `AGENTS.md` | same | package law only; a test a card names must exist (`sync-rules --check`); markers forbidden | its `TARGETS` row; a new package 220 | hand + generated twin |
| `rules/chat-instructions.md` | Claude desktop Chat/Cowork, claude.ai and ChatGPT projects, pasted verbatim | Work-agent card: pointers at Rules, Docs, Main; the claim line; the door; the prohibitions | 250 | hand |
| `rules/redeye.md` | any agent once a prompt from Pato begins with `activate Redeye`: Claude Code's prompt hook prints it; `autonomy.mdc`, `AGENTS.md` and the chat card point at it | the Redeye protocol (mode 6): asking is prohibited, the conductor's loop over the whole queue, three builders and one merge line, what the bypass does not buy | 900 | hand |
| `.cursor/rules/autonomy.mdc` | Cursor | one pointer at Rules, and the Redeye clause | 128 | hand |
| `.claude/skills/*/SKILL.md` | Claude Code | procedures (the doctor) | 1,500 per skill directory | hand |
| `.github/README.md` | humans on GitHub; the repo is public | one paragraph on what Mesita is, pointers at Rules and Docs, contributions closed | 150 | hand |
| `.github/SECURITY.md` | outsiders reporting a hole | a real contact and scope; no bounty | 100 | hand |
| `.github/CONTRIBUTING.md` | humans opening a PR | unsolicited PRs closed; agents and Pato only; issues via Linear | 100 | hand |
| `.github/PULL_REQUEST_TEMPLATE.md` | every PR author | the `Closes` and `Docs:` skeleton `closes.yml` requires, as HTML comments so a stub cannot fail the gate | 60 | hand |
| `.github/ISSUE_TEMPLATE/config.yml` | humans on GitHub | blank issues off; two contact links, Linear team Mesita and the private security advisory | — | hand, YAML |

## The law they obey

- **The allowlist grows by name.** Only the files above, plus `.claude/`, `.cursor/`, `.codex/` and `.github/`, may be markdown in the repo; any other markdown fails CI. Knowledge → `docs/`, in a listed domain folder. Task context → Linear. Code notes → code comments.
- **Every card names its reader**, carries pointers and the loop, never knowledge.
- **Every file has a ceiling.** A skill's is its directory's; every other file's is a row in `scripts/sync-rules.ts`, set to max(ceil(words × 1.10), words + 20) at its last from-scratch rewrite, and an unbudgeted file fails CI. Over it: cut, or raise the row with the reason in the diff, never a quiet bump. Present law only, no history trails.
- **Redundancy is accepted.** A card may repeat another card. What is banned is knowledge in a card and a hand edit to a generated file.
- **Generated output is never hand-edited.** The root `CLAUDE.md` block ← `rules/README.md` §0; `AGENTS.md` ← its sibling `CLAUDE.md`; brand outputs ← `assets/brand/brand.json`.

## How to change one

Edit the file: `rules/README.md` for §0, a package `CLAUDE.md`, or a card. Run `deno task sync-rules`. Ship through SADLC. A new markdown file: its row here, and its allowlist line and budget in `scripts/sync-rules.ts`, in one PR.
