# Reservations

The words for booking a table. A guest asks in the app; Mesita's voice agent phones the place; the answer comes back to the guest. The flow end to end is in [Reservations](../reservations/README.md), the agents in [Voice agent](../voice-agent/README.md).

- **reservation** — a guest holding a table (`reservations`). Requested by the guest on the place screen's **Reserve**, placed by the **Reservationist** on the phone. No bonus and no credit, deliberately. The guest's reservations live on **Me › Reservations**, their own page (MESITA-6959).
- **Reserve** — the place screen's button and the page it opens. Shown only where the place takes reservations; once the guest holds one, the button reads **Booking** or **Booked** with the time.
- **monthly cap** — how many reservations and changes a guest may ask for in a calendar month, every one counted whatever it became: the number on Admin › Settings › Reservations (10, `reservations_per_guest_month`), unless an operator set a per-guest override.
- **Plan** — the guest's plan: **Free · Mesita One**, on Me › Plan (`consumer-plan-get`, `consumer-plan-start`, `consumer-plan-cancel`). [Consumers](../consumers/README.md).
- **Mesita One** — the guest's paid Plan, US\$1 a month through Stripe Subscriptions on Mesita's account; meant to raise the monthly cap; off at launch. The stored value is `consumers.plan = 'premium'`, and code keeps Pro (`PRO_PRICE_CENTS`, `already_pro`). Pro is never a copy word: it was Premier's old name, and no screen names it.
- **Accepts reservations** — the place's switch (`reservations_enabled`), on Mesita Business under Profile › Settings.
- **Test call** — an operator setting that sends the agent's calls to a test number or to the guest's own phone instead of the place.
