# Simulated calls

The agents are tested two ways: free unit tests that pin the shape of each workflow, and simulated calls that ElevenLabs runs against the live agents with a scripted caller. Simulated calls cost credits, roughly one short call each, so a change runs only the calls it fixes. This page lists what is tested and the ladder to follow, cheapest first.

## Unit tests (free)

`deno test` on `supabase/supabase/functions/_shared/reservations/reservationist/` runs, among others:

- `index.test.ts`: every edge wired to real steps; each agent's tool steps use only its own tools and every tool is used; no unconditional way back into a tool step; a3 cancels only on a yes after the read-back, with two searches at most; every inbound call takes the daily cap first and a refused call can only say its line and end; the guardrails read back clean and run blocking; no agent says "ticket" or hands out the guest's phone; the knowledge holds the money facts and names no retired product.
- `tests.test.ts`: test names are unique, each has a scenario and a success condition, and the "already noted" calls carry the engine's own note.
- `mirror.test.ts`: the `elevenlabs/` mirror matches the source.
- `sync/modes/tests.test.ts`: an unknown test label is refused, never read as "all", because that would spend money.

When a rule can be a structural test, write it here before spending a call.

## The simulated calls

`tests.ts` holds the scenarios (a3's in `tests-a3.ts`, spread back in at the same place), each with a scripted caller, call variables and success conditions. Sync mode `tests` pushes them by name (prefix `mesita ·`). Every tool is mocked, so a run writes nothing; a tool the test gives no answer for fails, and every a3 call is let past the daily cap. A simulation is text: it does not hear the pause before the greeting, a spoken interruption, or how many seconds a hold lasts.

They cover, by agent:

- **a1:** takes a time inside the window alone; never agrees to a deposit; books and confirms once; asks if the table is already noted; never accepts another hour; holds every offered time; a guest who cancelled mid-call; moves a confirmed table; asks if the table is already moved; delivers a cancellation; releases offered times; tells the place which offered time the guest took; tells the place the guest kept the original table; voicemail leaves no details; a talking phone menu is a machine; on hold and nobody comes back; switches to English; uses the place notes; never gives the guest's phone. "Books and confirms once" also checks that a1 leaves Mesita's number unasked.
- **a2:** identity first, options once; not booked, said once; place cancelled; a guest who asks for a new time (not booked until the place takes it: a2 says Mesita will call and confirm); tells a stranger nothing (a third person on the line hears no details); a refused cancel says why.
- **a3:** place cancels by the guest's name; the "search: …" calls; the "change: …" calls; a place calling from another number; a caller with no account cannot hear or cancel a table; the "line: …" calls (a guest books, a caller with no account books, a no books nothing, a guest cancels); "spoof: cannot touch another place's table".

## Testing on a budget

1. **Free first.** Run the unit tests. A structural mistake fails there for nothing.
2. **Read before you re-run.** A failed call's transcript (`test_results` with `raw: true`, or the job log) usually says why. Re-running the same call on the same prompt only tells you whether it is flaky.
3. **One call: the one you are fixing.** Name it in a commit message of the PR, one line per call: `Agent-tests: never accepts another hour`. The squash commit keeps the line, and the deploy runs only those calls, one at a time, stopping at the first failure or at "Insufficient credits". No line, no call. Add at most one neighbour the change could break, such as the call in the same workflow step.
4. **Re-run without a deploy.** `deno task agent-test "<label>"` from the repo root runs one call against the live agents. It needs the Supabase CLI logged in, and runs nothing until the deployed sync answers `tests_filter: true`.
5. **Flaky?** Re-run that one call once. Two passes out of three is noise: tighten the test's wording, not the agent.
6. **The whole suite only on purpose**, as a manual run of the agents deploy with `tests: all`: after a change to `facts.ts`, `settings.ts` or `closing.ts`, which every call reads. Never after every small fix.

Sync mode `run_tests` takes `{ tests: [label] }` (a label or the full `mesita · a1 · …` name) and answers one invocation id per agent; `test_results` reads a run back. An unknown label is a 400 error.
