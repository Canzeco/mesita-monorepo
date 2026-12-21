# The agents

Mesita has two ElevenLabs agents on one phone number: Outbound to Place (a1) and Inbound from Place (a3). Outbound to Guest (a2) was removed (Pato, 2026-12-17; [Calls to guests](../future/guest-calls.md)). Mesita calls the place, and the place calls Mesita from its saved number. A guest never needs to call: everything theirs is in the app. Each errand an agent runs is a step in its workflow with its own prompt and tools, picked by the call's `call_context`; a new errand never adds an agent or a transfer. This page says what each agent does, what a1 may decide alone, and the rules both keep.

## Who does what

| Agent | Direction | Errands (`call_context`) |
| --- | --- | --- |
| **a1** Outbound to Place · `eleven-a1 (es-mx) · outbound to place` | Mesita → place | `booking` (ask for a table) · `modification` (move a confirmed table) · `cancellation` (release a table) · `offer_release` (let go of the times the place offered) · `change_declined` (the guest kept the original table after the place asked to change it) · `offer_taken` (which offered time the guest took, under the name on the reservation, and that the other offered times can go) |
| **a3** Inbound from Place · `eleven-a3 (es-mx) · inbound from place` | place → Mesita | Takes the caller's daily slot, looks the number up among the places' saved phones, then serves that place; any other number is told where to go ([Who is calling](who-is-calling.md), [Place calls in](place-calls-in.md)) |

a3 keeps the tool names `a4_find_reservation`, `a4_cancel_reservation` and `a4_change_reservation` from a fourth agent that was merged into it; there is no a4.

Each agent is one file in `supabase/supabase/functions/_shared/reservations/reservationist/` (`a1.ts`, `a3.ts`): its name, first message, short prompt, role lines and workflow graph. The call's facts (place, guest name, party, date, time, notes, the place notes, the reference code, the run token) ride as dynamic variables set by the engine, never in the prompt.

## a1, the booker

a1 has no first message: it waits for the place to speak, then opens with «¡Hola, buenas! Le llamo de Mesita por una reservación a nombre de {guest}.» and asks for a person who takes reservations if a switchboard answers. It has no keypad: at a phone menu it stays quiet and waits for a person. Every wait is bounded ([How a call sounds](how-a-call-sounds.md)). It reports the result once, with `a1_report_outcome` (Edge Function `agent-booker-outcome-report`), before saying goodbye. The verdicts are `confirmed`, `counter_offer` (with each offered time as a structured option, at most five), `declined`, `unreachable` (a person answered but nobody who books, or they asked a1 to hold and nobody came back), `machine` (a menu, a recording, a voicemail, hold music or a line where nobody speaks, and no person) and `wrong_number`. On a notice (cancellation, offer release, change declined, offer taken) it reports only `machine`, and on `offer_taken` also `declined` when the time the guest took is no longer free.

An answered booking call that ends without a report is unread: the engine counts it as no answer and calls again ([How a call ends](how-a-call-ends.md)).

### A release never sounds like a confirmation

A `cancellation` notice (the place releases a table: the guest cancelled, or a move failed and the old table goes) opens with one fixed line after the greeting: «Le aviso que {guest} cancela su reservación del {date} a las {time}, así que ya pueden liberar esa mesa.» If the place says it has the table noted, or reads it back, a1 says that is why it calls and the table is cancelled; it never reads the details back as if the table stood, and never leaves Mesita's number for changes. The "already noted" check after an unread call applies to `booking` and `modification` only, and the `confirmed`, `counter_offer` and `declined` branches are entered only on those two contexts (`declined` also on `offer_taken`). A release after a failed move once played out as a confirmation to the place (MESITA-7606).

### a1 leaves Mesita's number

Before it hangs up on a table the place just gave, on offered times the place is holding, and on a notice that leaves a table standing (`change_declined`, `offer_taken`), a1 says, without being asked: «Para cambiar o cancelar esta mesa, llamen a Mesita al más uno, seis dos ocho, dos nueve seis, cero siete uno cero, desde este teléfono del restaurante.» The number is Mesita's own line, spelled from the one constant that also dials (`MESITA_LINE`, `MESITA_LINE_SPOKEN`). It asks for the restaurant's own phone because that is the only one a3 serves. It never gives the guest's number, and never says it has it.

### What a1 decides alone

- **Inside or outside, which table, passing the notes on.** The call carries `seating` («adentro», «afuera», «en la barra», or empty for no preference) and the guest's notes, including allergies.
- **A time inside the guest's window.** When the guest gave a window (`window_from`/`window_to`; empty when the time is exact or the call moves a table), a1 takes any time inside it on the spot without asking anyone. `agent-booker-outcome-report` takes `confirmed_time` (HH:mm) and answers 422 `outside_window` to a time outside it (`judgeReportedTime` in `_shared/reservations/reservation-legs.ts`). A confirmed outcome moves `reserved_at` to the reported time.
- **Terms.** It may accept a table time limit or a tolerance and reports them as `terms`, stored as `confirmed_terms` and shown to the guest on the confirmed table.

### What a1 never accepts

A time outside the window, another day, a bar or shared table nobody asked for, a deposit, a card guarantee or a minimum spend. Those are options and the guest decides, even when the place names one after saying yes: a table offered only with a payment condition is a counter-offer, never "confirmed". On a counter-offer a1 asks the place to hold every offered time for a moment and says that not holding all of them is fine. A reservation carries no payment, so a1 never says a deposit is paid in the app. It never changes the party size or the name.

## Rules both keep

- Never give the guest's phone to the place, or anyone's number to anyone. Mesita relays in both directions, and the only number an agent may say is Mesita's own.
- A table is booked and looked up by the name typed on the reservation. The 8-digit reference code is secondary and comes from the tools; nobody on the line has to know it.
- A place changes its reservation phone or stops reservations in Business › Reservations, not on the phone.
- Only the reservations of the place on the line; never confirm or deny anyone else's ([Who is calling](who-is-calling.md)).
- No money on the phone: no charges, refunds, balances, amounts or prices.

## What the agents know

Every agent's knowledge doc is the shared facts block (`facts.ts`, in Spanish) plus its own role lines, named with the knowledge version (`a1-kb-v<N>`, `KB_VERSION` in `index.ts`). The facts say what Mesita is (an app to discover places, reserve and pay), how a reservation works (day, time, 1 to 10 people, first and last name, notes; the place's Reservations switch and phone, Google's number when the owner set none; the phases the guest sees), who talks to whom, how to speak, and who is calling.

On money the facts say Mesita handles money only as prepayment, inside the app: a guest buys credits at a place (a voucher with a bonus, [Vouchers](../vouchers/README.md)) and pays a bill with them when the waiter scans their QR ([Pay bill](../pay-bill/README.md)); for a place, Mesita brings more customers and prepaid sales, and Premier shows it higher. The facts name the two voucher sizes on sale, chico and grande (Small and Big). The agents name no amount, price or plan on the phone, so a price change never makes them wrong; a product change is a `facts.ts` edit plus a `KB_VERSION` bump. `index.test.ts` fails if the knowledge names a retired product (App Payments, App Prepayments, House Credits, a waiter's code, cashback, Welcome; [Vocabulary](../vocabulary/README.md)) or the word "ticket".
