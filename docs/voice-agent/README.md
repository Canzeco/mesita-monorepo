# Voice agent

Most restaurants in Monterrey take reservations by phone, not through an app. So when a guest taps Reserve, Mesita does what a good host would do for them: it phones the place, asks for the table under the guest's name, and tells the guest what the place said. The voice agent is the software that makes those calls. It introduces itself as **Mesita**, speaks Mexican Spanish in a woman's voice (ElevenLabs' **Jess**), switches to English when the other side speaks it, and answers Mesita's one phone number when a place or a guest calls back. The bar it is held to is the best human host on the phone: short, natural, says each thing once, never promises what the place did not say, and never gives anyone's number away.

There are three agents, all hosted by ElevenLabs and dialled over Twilio. **a1** calls the place (book, move, cancel, and a few short notices). **a2** calls the guest (the place's answer, other times offered, a cancellation, a reminder), but only when the guest asked for a call on the Reserve page; the app always tells them anyway. **a3** answers the line: it recognises the caller by number, never by what they say, and serves a place, a guest, or a stranger with a reservation code. Each agent is a workflow of small steps; the model never decides who is calling or when a write happens, a tool result or a waiting step does.

A reservation's life is a chain of calls. The engine (`internal-reservation-call-place`) places one call and stops; the result comes back later, from ElevenLabs' post-call webhook or from the minute cron's read, through one door that applies it once. A booking call that nobody answers is retried on a protocol paced by the place's opening hours until it gives up. Everything about the agents (prompts, voice, tools, workflows, guardrails, the webhook, the simulated test calls) lives in the repo and is pushed to ElevenLabs on merge; the console is never the source. The reservation itself (the Reserve page, the ticket, the place's switch, the cap) is [Reservations](../reservations/README.md); the Me › Notifications row and the push each outcome writes are [Notifications](../notifications/README.md).

## Topics

- [The three agents](three-agents.md)
- [How a call sounds](how-a-call-sounds.md)
- [A reservation's calls](reservation-calls.md)
- [How a call ends](how-a-call-ends.md)
- [The retry protocol](retry-protocol.md)
- [Who is calling](who-is-calling.md)
- [Place calls in](place-calls-in.md)
- [The post-call webhook](post-call-webhook.md)
- [ElevenLabs and Twilio](elevenlabs-and-twilio.md)
- [Code and deploy](code-and-deploy.md)
- [Simulated calls](simulated-calls.md)
