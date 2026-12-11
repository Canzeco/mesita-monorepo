# The agents' code and tests

How the [three agents](three-agents.md) are written, pushed to ElevenLabs and tested.

## Where they live

- **Everything is in one folder:** `supabase/supabase/functions/_shared/reservations/reservationist/`: `facts.ts` (one Spanish facts block every agent knows), `closing.ts` (how to hang up), `settings.ts` (voice, LLM, speech, turn-taking, guardrails, in code), `tools.ts` (the tools), `graph.ts` (workflow blocks), `a1.ts`…`a3.ts` (each agent whole: first message, short prompt, tools, workflow), `index.ts` (each agent's knowledge = facts + its role lines, the knowledge version `KB_VERSION`, and the hash of what was pushed), `sync/` (the sync's modes, one file each in `sync/modes/`). Change the facts text → bump the knowledge version in `index.ts`.
- **`elevenlabs/` at the repo root** is the generated mirror of what is pushed: `fleet.json` (the three agents, their tools, workflow steps and tests at a glance), `agents/a1.json`…`a3.json` (each agent whole), `tools.json`, `tests.json`, plus the package's `CLAUDE.md` and its generated `AGENTS.md`. Never hand-edited: `deno task sync-elevenlabs` rewrites it from the source folder and `mirror.test.ts` fails CI when it drifts, so a change to an agent shows up in the PR as a diff of this folder. JSON, not prose: the why stays in these Docs.

## The repo wins

`internal-reservationist-sync` pushes everything for all three agents on every run and stores each agent's hash; a console edit lasts until the next run. Modes: `fleet` (tools, prompts, first messages, settings, guardrails), `knowledge` (one doc per agent, named with the knowledge version), `workflows`, `phones`, `prune`, `calls`/`transcript` (read live calls), `webhook` ([The post-call webhook](post-call-webhook.md)), `version` (the hash the deployed sync would push), and `inspect`, which reads every agent back and reports `in_sync`.

**Deploys on merge.** `.github/workflows/agents-deploy.yml` runs `supabase/scripts/sync-agents.sh` on every push to main that touches the agents. It hashes what main would push (`specHash()` in `index.ts`), waits until the deployed sync answers the same hash (mode `version`; the Supabase integration deploys a few minutes after the push), then waits for the post-call door version (`POST_CALL_DOOR_VERSION`) and for every `agent-*` function's tool door version (`AGENT_TOOL_DOOR_VERSION`), so a workflow is never pushed ahead of the tool door it calls, and only then runs fleet → phones → knowledge → workflows → tests → inspect → webhook. It runs **only the simulated calls the merge names**, one at a time, and stops at the first failure (Testing on a budget, below). Results go in the job summary. A sync failure fails the job; a failed call is a warning. It can also be run from the Actions tab (workflow_dispatch) or by hand.

## Guardrails

Every agent carries ElevenLabs guardrails, in code (`GUARDRAILS` in `settings.ts`, written to `platform_settings.guardrails`). Mode `fleet` merges them into the agent's other platform settings, reads them back, and fails the deploy if a switch or rule differs (`guardrailsDrift` in `index.ts`); a console change lasts until the next deploy.

- **On:** **Focus** (stay on the goal), **Manipulation** (prompt injection; matters most for a3, which anyone can call), **Content** on what the agent says: harassment, profanity, religion or politics, self-harm, sexual, violence. Medical and legal stays off because a1 passes on a guest's allergy note.
- **Custom**, backstops for rules the prompts already state and the simulated calls test: «never says a phone number or an email» (an 8-digit reservation code, dates, times and prices are fine) and «never agrees to a payment for a table» (deposit, card guarantee, minimum spend, paying in the app).
- **A trip never hangs up:** the turn is retried with a Spanish note telling the agent to go back to the workflow, so a false positive costs one rephrased sentence. Content and Custom run in **blocking** mode: each reply waits for the check before it is spoken, which costs a little latency per turn. ElevenLabs allows a retry only in blocking mode; streaming offers only hanging up (pinned in `index.test.ts`). Custom rules run on ElevenLabs' default small model, once per agent turn. If calls feel slow, the custom rules are the first thing to drop.

## Simulated calls

Simulated callers live in `_shared/reservations/reservationist/tests.ts`, one scenario, call variables and success conditions each (confirm once, say each thing once, English, never accept another hour, hold every offered time, a guest who cancels mid-call, move a confirmed table, deliver a cancellation, release offered times, voicemail with no guest details, a talking phone menu is a machine, never give the guest's phone, use the place notes, identity before details, one confirmation on a cancel, tell the guest the place cancelled, a guest who asks for a new time). A new time is not booked until the place takes it: a2 says Mesita will call and confirm. a2 registers a confirmation only after the guest accepts, chooses an offered time, or names another time. Sync modes: `tests` pushes them by name (prefix `mesita ·`), `run_tests` runs each agent's (answers one invocation id per agent), `test_results` reads a run back. Every tool is mocked, so a run writes nothing. A simulation is text: it does not hear the pause before the greeting or a spoken interruption.

## Testing on a budget

Every simulated call spends ElevenLabs credits, about one short call each, so a fix runs the call it fixes, not the whole suite. The ladder, cheapest first:

1. **Free first.** `deno test` on `_shared/reservations/reservationist/`. `index.test.ts` pins the workflow's shape (which step can reach which tool), so a structural mistake fails here for nothing. Before spending a call, write the rule as a structural test when it can be one.
2. **Read before you re-run.** A failed call's transcript (`test_results`, `raw: true`, or the job log) usually says why. Re-running the same call on the same prompt only tells you whether it is flaky.
3. **One call: the one you are fixing.** Name it in a commit message of the PR, one line per call: `Agent-tests: never accepts another hour`. The squash commit keeps the line, and the deploy runs only those calls, one at a time, stopping at the first failure or at "Insufficient credits". No line means no call runs. Add at most one neighbour that the change could break, such as the call in the same workflow step.
4. **Re-run without a deploy:** `deno task agent-test "<label>"` from the repo root runs one call against the agents already live. It needs the Supabase CLI logged in. The script runs nothing until the deployed sync answers `tests_filter: true`.
5. **Flaky?** Re-run that one call once. Two passes out of three is noise: tighten the test's wording, not the agent.
6. **The whole suite only on purpose**, as a manual run of agents deploy with `tests: all`: before turning the test line off, or after a change to `facts.ts`, `settings.ts` or `closing.ts`, which every call reads. Never after every small fix.

Sync mode `run_tests` takes `{ tests: [label] }` (a label or the full `mesita · a1 · …` name). An unknown label is a 400 error, never "all". This is pinned in `sync/modes/tests.test.ts` because it is money.
