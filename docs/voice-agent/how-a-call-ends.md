# How a call ends

Mesita never watches a call. The engine places it, saves its ElevenLabs conversation id and returns; the result arrives later, through one door that applies it exactly once. This page explains that door, how Mesita tells a person from a machine, and what happens to a call whose result it cannot read.

## One door, two callers

The engine (`internal-reservation-call-place`) places a call through ElevenLabs' Twilio outbound-call API, stores the conversation id on the ticket and stops, so a crash mid-call can neither lose a yes nor redial the place. The result is applied by `_shared/reservations/reservation-call-outcome.ts`, which has two callers. Beside it sit what it reads: the call result read off a conversation (`call-result.ts`), the ticket and its four legs (`call-outcome-legs.ts`), the per-leg decision (`call-outcome-decide.ts`) with the booking call's (`call-outcome-booking.ts`), the webhook signature (`call-signature.ts`) and the cron's view of a call in flight (`call-outcome-sweep.ts`). The callers:

- **The post-call webhook.** ElevenLabs posts a finished call, or one that never connected, to `webhook-elevenlabs-post-call`, signed ([The post-call webhook](post-call-webhook.md)).
- **The minute cron.** `cron-reservations-retry` reads each placed call once per sweep, from the first sweep after it is placed, and gives up 30 minutes after the claim.

The write is a compare-and-swap on the run token, the leg's status and the conversation id, so a second delivery, or the webhook racing the cron, changes nothing. Only the verdict a1 reported on the call confirms or declines a table; ElevenLabs' own guess at success never does. Every result closes the call's row in its leg's log (shown under each ticket on Admin › Places › Reservations, [Reservations](../reservations/README.md)) and releases the ticket's claim.

## A person or a machine

A call is **answered** when someone or something picked up. The platform flags a voicemail by its own `voicemail_detection` tool call on a transcript turn, or by an end reason naming voicemail; words in the transcript never count, even the word "voicemail".

- **Nobody spoke.** A pickup is a machine (`machine` in `readConversation`, `call-result.ts`) only when the transcript has no turn from the callee with text: nobody could have said yes.
- **a1 reported `machine`.** A phone menu, a recording, a voicemail or hold music answered and no person came on, or the line was picked up and nobody spoke (a1 waits, for a bounded time; it has no keypad). This counts as a machine pickup whatever the transcript holds.
- **The callee said something and a1 reported nothing.** A greeting and a person who said yes look the same, so this is answered with no verdict, voicemail flag or not.
- **A verdict a1 reported from a person** outranks all of the above. A conversation with no transcript, a voicemail end reason included, reads as answered with no verdict.

On the **booking call**, a machine pickup with no verdict is logged `no_answer` with a note (`no answer (voicemail)`, `no answer (nobody spoke)` or `no answer (phone menu or recording)`), uses one try like a call that rang out, clears any stored verdict for the retry, and the next call opens plainly. On the last try the ticket ends `unreachable`, and a move request releases the original table. So a real voicemail whose greeting the transcript holds as the callee's turn, and that a1 did not report as `machine`, ends the ticket `unresolved` rather than `unreachable` on the last try: guarding against a double booking is worth that.

**Notices** (a cancellation to the place, or the place's cancellation to the guest) treat a voicemail differently: it earns one more call, and on the last call the left message counts as delivered (`delivered — voicemail only`). A pickup where nobody spoke, or a menu or recording a1 reported as `machine` (`machineReported`, read from its own `a1_report_outcome` call), told no one: it is retried like no answer, its log row closes `no_answer`, and on the last call the notice ends failed and shows on Needs attention. The guest call and the reminder keep their own voicemail rules.

## Please hold, and nobody comes

A person who says "please hold" and never returns must not keep the line open. a1 waits in silence once, up to a minute (`HOLD_WAIT_SECONDS`, the `skip_turn` system tool), asks «¿Bueno? ¿Sigue ahí?» once, then reports `unreachable` and hangs up. It counts as no answer and uses one call. Under that sits ElevenLabs' own limit on the length of a call.

## A call Mesita could not read

Three cases count as no answer and use one try: a call not final 30 minutes after the claim, a call placed without a conversation id, and an answered call with a callee turn that has text but no verdict from a1. Why it was unread is written on the ticket's note (`last_call_state`) and in the function log. [The retry protocol](retry-protocol.md) schedules the next try.

Because the place may have noted the table on the unread call, **the next call opens by asking whether the table is already noted**, and a1 asks for one only when it is not (simulated call "asks if the table is already noted"). The question is asked only while no later call of that round has brought the place's answer (confirmed, counter-offer or declined); a placement failure, a call that rang out, a machine pickup, a call the platform killed and one answered by nobody who books leave the question standing. A call that moves a table asks whether it is already noted at the new time, and a1 does not move it twice ("asks if the table is already moved").

A run that died before it placed its call is cleaned up by the sweep's 10-minute reaper (`REAP_UNPLACED`, `call-outcome-sweep.ts`), and the ticket stops reading Calling.
