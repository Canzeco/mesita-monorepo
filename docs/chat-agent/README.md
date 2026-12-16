# Chat agent

**The Chat Agent is Memo, Mesita's AI agent in the guest app.** Memo is its name on screen and in its own voice; Mesita is the app and the company. A guest writes what they want in their own words ("somewhere quiet for a first date near me", "una mesa para dos hoy a las 8 en Pinto"), and Memo finds the place, checks the time and prepares the table. It can also list, change and cancel the guest's own reservations. Members use it in the phone app, from the **Memo** button beside Search's bar. mesita.ai does not have it.

**It proposes; only the guest's tap books.** The model can put a card on the screen with a new table, a change or a cancellation. Nothing is sent until the guest taps the button on that card, and the button calls the same Edge Function as the Reserve page ([Reservations](../reservations/README.md)). The chat's own function never writes a reservation.

Each turn is one conversation between the **chat model** and nine tools. The model reads the guest's message, calls the tools it needs (find a place, search, read hours, propose a table) and answers in a few plain sentences. Searching goes through Discovery's pipelines: **Name** for a named place, the **Catalog score** for kinds of place or "near me", and **Deep**, which compares the meaning of the guest's words with each place's own summary. The server keeps no conversation: the app resends the thread each time.

One Edge Function serves it, `consumer-memo-ask`. The code is in `supabase/supabase/functions/_shared/discovery/`: `memo-ask.ts` (the turn), `memo-openai-turn.ts` (the model call and its tool rounds), `chat-tools.ts` (the tools), `chat-wiring.ts` (what they read), `chat-agent.ts` (search: plan and merge), `deep-pipeline.ts` and `memo-prompt.ts` (the voice and the rules). The screen is `apps/mobile/shared/src/features/ask/`. How the other pipelines work is [Discovery](../discovery/README.md) and [Search](../search/README.md).

The workflow and the tools as pictures: [Diagrams › Memo](../../diagrams/memo.md).

## Topics

- [A turn, step by step](a-turn.md)
- [The tools, and what the model may see](tools.md)
- [The Deep pipeline](deep-pipeline.md)
- [The Ask endpoint](ask-endpoint.md)
- [Status and limits](status-and-limits.md)
