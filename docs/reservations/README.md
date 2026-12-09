# Reservations

**The agent's name is Mesita**: the agent has no name of its own. The first words are «¡Hola, buenas! Le llamo de Mesita por una reservación a nombre de …» (a1, calling the place), «¡Hola! Le llamo de Mesita. ¿Hablo con …?» (a2, calling the guest) and «¡Hola! Soy Mesita. ¿En qué le puedo ayudar?» (a3, answering). Calls start in Spanish; when the other side speaks English or did not understand the greeting, she goes on in English and says "Hello, this is Mesita" once. Asked if she is a person or a machine, she says she is Mesita's AI agent. The name and the feminine self-reference come from one constant (`AGENT_NAME`, `AGENT_SELF` in `_shared/reservations/reservationist/settings.ts`). Voice: **Jess** (`x5O3bgPT2grYhry6qmWR`), a female voice. Mode `inspect` checks the live voice (`checks.voice`), so a deploy whose voice did not land is out of sync. Where the apps say who makes the call, they name Mesita ("Mesita calls …") or "Our AI agent".

**Why this matters.** The reservations agent is one of the biggest things that sets Mesita apart, so it must be exceptional at its one specialized job, not merely adequate. It handles many tasks, each with its own workflow: booking, moving or releasing a table, negotiating other times, telling the guest, taking a call back from a place or a guest. On every one of them it should sound like the best human host on the phone: natural, brief, polite, never asking what it already knows, never repeating itself, never confirming twice, letting people interrupt, switching language when needed, and never agreeing to something the guest didn't ask for. Every prompt, workflow and test is held to that bar, and a call that falls short of it is a defect to fix, not a quirk to accept.

**Reservations — Mesita phones the place for the guest.** A guest asks for a table in the app; a voice agent phones the place, gets a yes, a no or other times, and tells the guest. Nobody cancels silently and no reservation is left hanging: every reservation ends Confirmed, Declined, Cancelled or Expired, and the guest is told. The guest and the place never call each other: always guest → Mesita → place and place → Mesita → guest. A reservation carries no payment, voucher or reward. Code wins on any conflict; fix this page the same session.

## Topics

- [A. The guest's side](guest-side.md)
- [The Reserve page](reserve-page.md)
- [The monthly cap and cancels](reservation-cap.md)
- [The calendar feed](calendar-feed.md)
- [Notifications and push](guest-notifications.md)
- [B. The place's side — one switch, one number](place-side.md)
- [C. The three agents](three-agents.md)
- [Place calls in](place-calls-in.md)
- [The agents' code and tests](agents-code-and-tests.md)
- [D. A reservation's calls](reservation-calls.md)
- [The retry protocol](retry-protocol.md)
- [The post-call webhook](post-call-webhook.md)
- [E. Always moves](always-moves.md)
- [The paths, end to end](paths-end-to-end.md)
- [Place notes](place-notes.md)
- [F. Admin and testing](admin-and-testing.md)
- [G. Not built](not-built.md)
