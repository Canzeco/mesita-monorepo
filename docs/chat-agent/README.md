# Chat agent

**The Chat Agent is Mesita's conversational concierge, called Ask AI in the apps and "Mesita" in its own voice.** A guest writes what they want in their own words ("somewhere quiet for a first date near me", "sushi barato por aquí"), and Mesita answers in a few plain sentences, recommending only real Mesita places. It is built but switched off for guests: the server answers members today, but no guest screen sends a message. The phone has no Ask AI button since MESITA-6960 (Pato: "I don't have AI there"); on mesita.ai it points to the app.

Each turn runs in two stages. First the **Chat Agent** reads the guest's intent with one structured model call (a place they named, kinds of place, "near me", and the qualities they want) and calls Discovery's pipelines for it: **Name** for a named place, the **Catalog score** for kinds of place or "near me", and **Deep** for qualitative wishes. **Deep** is the pipeline that exists for this: it embeds the guest's words and finds the places whose own summary is closest in meaning. The agent merges what the pipelines found into one short list, grouped by why each place is on it. Then the **chat model** answers the guest, with that list in front of it and the instruction to recommend only from it. Nothing in a turn writes anything, and the server keeps no conversation: the app resends the whole thread each time.

One Edge Function serves it, `consumer-memo-ask` (Memo is the code name). The code is in `supabase/supabase/functions/_shared/discovery/`: `memo-ask.ts` (the turn), `chat-agent.ts` (intent, plan, merge), `deep-pipeline.ts`, `memo-openai-turn.ts` (the model call) and `memo-prompt.ts` (the default voice). How the other pipelines work is [Discovery](../discovery/README.md) and [Search](../search/README.md).

## Topics

- [A turn, step by step](a-turn.md)
- [The Deep pipeline](deep-pipeline.md)
- [The Ask endpoint](ask-endpoint.md)
- [Status and limits](status-and-limits.md)
