# Code and deploy

The agents are config-as-code: every prompt, setting, tool, workflow, guardrail and test lives in one folder of the repo, and a merge to `main` pushes it to ElevenLabs. The console is never the source; an edit made there lasts until the next sync. This page shows where the code lives, what the sync function does mode by mode, how `inspect` proves the live agents match, and how a merge deploys them.

## Where the code lives

**The source:** `supabase/supabase/functions/_shared/reservations/reservationist/`.

| File | What it holds |
| --- | --- |
| `facts.ts` | The one Spanish facts block every agent knows |
| `closing.ts` | How to hang up (`CLOSING`), how to sound natural (`NATURAL`), what to say after a refused cancel |
| `settings.ts` | Name, voice, Mesita's number as it is spoken, model, speech recognition, turns, languages, call caps, hold wait, system tools, guardrails, and what a call may override |
| `tools.ts` | The webhook tools and the Edge Function behind each |
| `graph.ts` | Workflow building blocks (talk steps, tool steps, edges) |
| `a1.ts`, `a2.ts`, `a3.ts` | Each agent whole: name, first message, prompt, role lines, workflow |
| `index.ts` | Each agent's knowledge (facts + role lines), `KB_VERSION`, the prompt hash and the spec hash |
| `post-call-webhook.ts` | The webhook spec ([The post-call webhook](post-call-webhook.md)) |
| `tests.ts`, `tests-a3.ts` | The simulated calls ([Simulated calls](simulated-calls.md)); a3's live in `tests-a3.ts` and `tests.ts` spreads them back in place |
| `sync/` | The sync: `run.ts` dispatches, `sync/modes/` has one file per mode |

A change to the facts text needs a `KB_VERSION` bump, because the knowledge doc is named with it (`a1-kb-v<N>`).

**The mirror:** `elevenlabs/` at the repo root is generated from the source: `fleet.json` (the three agents, their tools, workflow steps and tests at a glance), `agents/a1.json` to `a3.json`, `tools.json` and `tests.json`, beside the folder's hand-written `CLAUDE.md`. The generated files are never hand-edited: `deno task sync-elevenlabs` rewrites it, and `mirror.test.ts` fails CI when it drifts, so a change to an agent shows in the PR as a diff of this folder.

## The sync function

`internal-reservationist-sync` holds the ElevenLabs key and makes the workspace match the repo. It takes `{ "mode": … }`:

| Mode | What it does |
| --- | --- |
| `fleet` | Upserts the tools, adds the voice if missing, pushes every agent's prompt, first message, tools, settings and guardrails, reads the guardrails and the call-length permission back, and stores each agent's id and prompt hash in `app_config.agents_config` |
| `knowledge` | Pushes each agent's one knowledge doc, named with `KB_VERSION` |
| `workflows` | Commits each agent's workflow graph, with tool steps wired to the live tool ids |
| `phones` | Imports the lines and binds them to a3 ([ElevenLabs and Twilio](elevenlabs-and-twilio.md)) |
| `webhook` | Registers and checks the post-call webhook |
| `tests` · `run_tests` · `test_results` | Push the simulated calls, run named ones, read results |
| `inspect` | Read-only check that the live agents match the repo (below) |
| `version` | The spec hash of the deployed code, and whether it can run named tests (`tests_filter`) |
| `calls` · `transcript` | Read-only: recent conversations, or one replayed, so prompts are never tuned blind |
| `prune` | Run by hand: deletes agents that left the fleet (a key `agents_config` still names, or a workspace agent named like `eleven-a4 (…`) and drops their key, and the tools named in `RETIRED_TOOLS` (`tools.ts`). No other tool is ever deleted |

## Inspect

`inspect` reads every agent back from ElevenLabs and compares it with the repo. Each agent gets eight checks, and `in_sync` is true only when all pass for all three:

- **prompt_hash**: the live prompt and first message hash to the repo's (the stored hash is shown beside both).
- **tools**: the attached tools are exactly the agent's own.
- **knowledge**: one doc, named with the current `KB_VERSION`.
- **end_call**: the hang-up system tool is on.
- **workflow**: a workflow starts at the start step.
- **voice**: the live voice is Jess.
- **call_length**: the live length limit is the repo's, and a call may set its own.
- **hold_wait**: the live silent wait is the repo's.

It also reports, without judging, what a person checks after changing `settings.ts`: the language and its presets, whether the first message is empty, the turn settings, the client events, every workspace tool's interruption mode, and every agent in the workspace.

## Deploying on merge

`.github/workflows/agents-deploy.yml` runs `supabase/scripts/sync-agents.sh` on every push to `main` that touches the source folder, the sync function, the script or the workflow; it can also be run from the Actions tab. It runs only on `main`, because the job holds the Supabase access token.

1. It computes the spec hash of what `main` would push (`specHash()` in `index.ts`: prompts, settings, tools, knowledge, workflows, tests, webhook and door version) and waits until the deployed sync answers the same hash in mode `version`. Supabase's GitHub integration deploys functions a few minutes after the merge, so this stops it pushing the previous deploy's agents.
2. It waits until the post-call function answers the current `POST_CALL_DOOR_VERSION` and every `agent-*` function answers the current `AGENT_TOOL_DOOR_VERSION`, so a workflow is never pushed ahead of the tool it calls.
3. It runs `fleet`, `phones`, `knowledge`, `workflows`, `tests`, `inspect` and `webhook`, in that order, and writes each result and the webhook list to the job summary. A failed mode fails the job. Every mode answers the `spec_hash` of the code that ran it (`stampSpec` in `sync/run.ts`): right after a deploy Supabase can still serve one call from the old copy, so a mode whose hash is not `main`'s, or that answers none, runs again after 20 seconds, at most five times (MESITA-7166).
4. It runs only the simulated calls the merge names, one at a time ([Simulated calls](simulated-calls.md)). A failed call is a warning, not a failure.
