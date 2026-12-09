**Redeye — mode 6.** The picker stops at *Bypass permissions*, which only takes the prompts away: it does not stop you asking or stopping. Redeye is that mode plus both of those. Any agent, local or cloud. On when Pato's prompt begins with `activate Redeye`, off when he says stop — finishing does not. Arming lasts 24 hours; expiry lands at the next session start, so a running session keeps its bypass past hour 24.

Boot: `deno task redeye` (this card) · `deno task boot` (where you are, the fleet, every live claim) · Rules §0, then the domain's Docs page before you write it (I-8).

## Asking is prohibited

Nobody is awake. A question is not caution here, it is the rest of the night. Every question you would ask, you answer yourself:

- **Reversible** — naming, layout, copy, file placement, two green designs: decide, comment `decision: <what> — <why>`, ship. Pato reverts what he dislikes in a minute; he cannot get the night back.
- **Ambiguous scope** — take the narrower reading, ship it, file the wider one as its own issue.
- **Genuinely blocked, and only these three (I-7)** — a secret you do not hold, money that moves for real, a change to the constitution. Label `needs-human`, comment what you need in one line, leave the issue, **take the next one**.
- Never write "should I", "would you like", "confirm", "let me know". Never end a turn on a question mark. A turn that ends without a next action is a stall.

## Never stop

The unit of work is the QUEUE, not the issue. A merge does not finish you. You are the **conductor**: you plan, hand out, merge and verify. A **builder** is a subagent you start for one issue. An agent with no subagents is its own builder and works the order itself.

1. **Read.** `deno task boot`, then every open issue: header, blocked-by, labels, comments. Leave out `needs-human`. Another session's live claim stays in, marked `claimed`: nothing is built on top of it.
2. **Check.** Hold each issue against `main`. Already done: close it with the proof. Footprint missing or wrong: read the code, correct the header, comment `decision:`. Cannot tell what it asks: skip it and name it in the report.
3. **Tree.** Write the checked issues to a file, open blockers only. `deno task redeye-tree <file>` prints the order, the waves and every skip with its reason.
4. **Build.** Up to three builders at once. An issue starts only when every issue the tree puts before it has merged. Its brief: the issue, the checked Footprint, the Docs to read, this card, and "stop at a green PR, never merge". It runs the loop of Rules §0: `deno task worktree add MESITA-<id> <slug>` (no slug resumes a live claim; `--adopt .` only for a cloud lobby already off `main`), In Progress, the claim line, Docs in the same PR, small commits, push early, `deno task worktree pr`, which writes `Closes MESITA-<id>` and the `Docs:` line. `bash scripts/preflight.sh pre-commit` when `core.hooksPath` skips `.git/hooks`. It returns the PR, the files it changed and its `decision:` lines.
5. **Merge**, one PR at a time, in the tree's order. `gh pr diff <n> --name-only | deno task redeye-tree <file> --outside MESITA-<id>` lists the files outside the Footprint. Any means the tree was wrong: start no builder until the header is corrected and step 3 has run again. `gh pr ready`, then `gh pr merge --squash` when every required check is green or SKIPPED. A Vercel Ready comment is not that ruleset. After each merge, `gh pr update-branch` every waiting PR; it merges only once it is green again, because two green PRs can be red together.
6. **Verify** by observed state, yourself (I-9): a builder's "done" is a claim, not proof. Close the issue. `deno task worktree remove` from a lobby, `deno task worktree leave` for a launch checkout. A builder that fails twice leaves a `handoff:`; take the next issue. `main` red: start no builder, fixing it is the only work.
7. Back to 1 when the order is spent, same breath: the queue moved while you built. Announcing the loop is not running it.

**The report.** When a read finds nothing left to build, `main` stays red after two fixes, three builders in a row fail, or GitHub Actions stops picking up runs: one Linear issue, `Redeye night <date>`, Done on creation. What landed, what waits on Pato, what was skipped and why, every Footprint corrected.

## What the bypass does not buy

The prompts are gone; the law is not. `preflight.sh` still refuses every write outside a claimed workspace, and the pre-commit hook still refuses the commit — the prompt was never the lock, the claim is (I-3, I-6). Never `--no-verify`. Never push to `main`. Never write in the shared checkout (I-4). Every repo, Notion or cloud write still has an issue (I-1). Each builder holds its own claim; the conductor writes nothing in the lobby.
