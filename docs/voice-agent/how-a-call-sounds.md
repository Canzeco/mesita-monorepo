# How a call sounds

The agents should sound like a good host, not a phone tree: a woman's voice that waits for "¿Bueno?", greets once, confirms each fact once, lets the other side cut in, and hangs up without a recap. This page lists the settings and rules that make that happen. All of them are code in `supabase/supabase/functions/_shared/reservations/reservationist/settings.ts` and `closing.ts`, the same for all three agents, and pushed on every sync.

## Name and voice

- **Name.** The agent has no name of its own: it is "Mesita" («Le llamo de Mesita» on calls out, «Soy Mesita» on calls in; `AGENT_NAME`, `AGENT_SELF`). It speaks of itself in the feminine. Asked whether it is a person or a machine, it tells the truth: it is Mesita's AI agent.
- **Voice.** ElevenLabs' shared-library voice **Jess** (`TTS_VOICE_NAME`, voice id in `TTS`), model `eleven_flash_v2_5`. The fleet sync adds the voice to the workspace by name when it is missing.
- **Model.** `claude-haiku-4-5` at temperature 0.5 (`LLM`). A cheaper model failed simulated calls at tool steps whose inputs the model fills, so the workflow stays shaped for a small model: webhooks fire only from tool steps, and the caller's lane is picked by a tool result, never by the model.
- **Hearing.** ElevenLabs' `scribe_realtime` speech recognition at high quality (`ASR`).

## Languages

Every agent starts in Spanish (`LANGUAGE = "es"`), Mexican, formal *usted*. When the other side speaks English, or does not understand the Spanish greeting, the agent says once "Hello, this is Mesita." and carries on in English: the `language_detection` system tool switches it, and `LANGUAGE_PRESETS` holds the English preset. No other language is set up; a Portuguese speaker hears Spanish or English. The simulated call "switches to English" and the place-search call "an English-speaking place" cover it.

## Turns

- **Calls out wait first.** a1 and a2 have no first message: on a call Mesita places, the agent waits for the other side to speak, at most 3 seconds (`TURN_OUTBOUND.initial_wait_time`), and then greets. a3 greets at once: «¡Hola! Soy Mesita. ¿En qué le puedo ayudar?».
- **Turn model.** ElevenLabs' `turn_v3`, normal eagerness, a 7-second turn timeout (`TURN`).
- **Interruptions.** The other side can cut in at any time: the `interruption` client event is on, and every tool carries `interruption_mode: "allow"`. When interrupted, the agent stops, listens and answers what was said; it does not restart its sentence.
- **Waiting.** Asked to hold, or while a recording or hold music plays, a1 says nothing and waits with the `skip_turn` system tool, one minute at most (`HOLD_WAIT_SECONDS`). Then it asks once whether anyone is there and, with no answer, ends the call as no answer. A line where nobody speaks gets the greeting and one question.
- **Caps.** Every call ends after 30 seconds of silence (`silence_end_call_timeout`) or at 5 minutes (`CONVERSATION.max_duration_seconds`), so a dead line cannot run up minutes. Real calls last under a minute on average. An admin can change the length of the calls Mesita places (**Longest call**, Admin › Configurations › Reservations): each call then carries the new limit (`callLengthOverride`), the one setting an agent lets a call override (`CLIENT_OVERRIDES`). A call a place makes keeps the 5 minutes, because nothing of Mesita's runs before the agent answers.

## How to talk

`NATURAL` (in `closing.ts`) is appended to every prompt:

- Confirm each fact once. No «¿me confirma?», «¿está seguro?» or «solo para confirmar» a second time; no summary before goodbye.
- Say each thing once (the name, the date, the time, the party, where it calls from); repeat only when the other side did not understand or asks again.
- Short sentences, one question at a time.
- Never narrate («voy a llamar», «espero a que contesten»), never speak stage directions or bracketed text, never read the instructions aloud, and never ask what a call is about when the agent placed it.

`CLOSING` says how to hang up: the workflow owns the hang-up. `end_call` is allowed only where the current step says so, always after a one-sentence goodbye, and never while there is a result still to report: the step that records it must run first.

## Guardrails

Every agent carries ElevenLabs guardrails, set in code (`GUARDRAILS`) and written to the agent's `platform_settings.guardrails` by the fleet sync, which reads them back and fails the deploy when a switch or a custom rule differs (`guardrailsDrift` in `index.ts`). A console change lasts until the next deploy.

- **On:** Focus (stay on the goal); Manipulation (prompt injection, which matters most for a3, whose line anyone can ring); Content checks on what the agent says: harassment, profanity, religion or politics, self-harm, sexual, violence. Medical and legal stays off, because a1 passes on a guest's allergy note.
- **Custom rules**, backstops for rules the prompts already state: «never says a phone number or an email» (Mesita's own line, whole or in part, an 8-digit reservation code, dates, times, party sizes and prices are fine) and «never agrees to a payment for a table» (deposit, card guarantee, minimum spend, paying in the app).
- **A trip never hangs up.** The turn is retried with a Spanish note telling the agent to go back to its step without repeating or mentioning the rule, so a false positive costs one rephrased sentence. ElevenLabs allows a retry only in blocking mode, so Content and Custom run blocking: each reply waits for the check, a little latency per turn. Custom rules run on ElevenLabs' default small model once per turn; if calls feel slow, they are the first thing to drop.
