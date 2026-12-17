# The three agents

Mesita has three ElevenLabs agents on one phone number, which is Mesita Line: Outbound to Place (a1), Outbound to Guest (a2) and Inbound from Any (a3). Mesita calls the place, and anyone calls Mesita: a place from its saved number, or a guest from their account's verified number to hear or cancel a table ([Guest calls in](guest-calls-in.md)). **a2 is switched off** (Pato, 2026-12-17): it stays on ElevenLabs and no code dials with it ([Calls to guests](../../future/guest-calls.md)). Everything a guest can do by phone they can also do in the app. Each errand an agent runs is a step in its workflow with its own prompt and tools, picked by the call's `call_context`; a new errand never adds an agent or a transfer. This page says what each agent does, what a1 may decide alone, and the rules all three keep.

## Who does what

| Agent | Direction | Errands (`call_context`) |
| --- | --- | --- |
| **a1** Outbound to Place · `eleven-a1 (es-mx) · outbound to place` | Mesita → place | `booking` (ask for a table) · `modification` (move a confirmed table) · `cancellation` (release a table) · `offer_release` (let go of the times the place offered) · `change_declined` (the guest kept the original table after the place asked to change it) · `offer_taken` (which offered time the guest took, under the name on the reservation, and that the other offered times can go) |
| **a2** Outbound to Guest · `eleven-a2 (es-mx) · outbound to guest` | Mesita → guest | `confirmation` · `counter_offer` · `not_booked` (Mesita could not get the table) · `cancelled_by_venue` · `reminder` |
| **a3** Inbound from Any · `eleven-a3 (es-mx) · inbound from any` | anyone → Mesita | Takes the caller's daily slot, looks the number up among the places' saved phones, then among the guests' verified phones, and serves that place or guest; any other number can only book ([Who is calling](who-is-calling.md), [Place calls in](place-calls-in.md), [Guest calls in](guest-calls-in.md)) |

a3 keeps the tool names `a4_find_reservation`, `a4_cancel_reservation` and `a4_change_reservation` from a fourth agent that was merged into it; there is no a4.

Each agent is one file in `supabase/supabase/functions/_shared/reservations/reservationist/` (`a1.ts`, `a2.ts`, `a3.ts`): its name, first message, short prompt, role lines and workflow graph. The call's facts (place, guest name, party, date, time, notes, the place notes, the reference code, the run token) ride as dynamic variables set by the engine, never in the prompt.

## a1, the booker

a1 has no first message: it waits for the place to speak, then opens with «¡Hola, buenas! Le llamo de Mesita por una reservación a nombre de {guest}.» and asks for a person who takes reservations if a switchboard answers. It has no keypad: at a phone menu it stays quiet and waits for a person. Every wait is bounded ([How a call sounds](how-a-call-sounds.md)). It reports the result once, with `a1_report_outcome` (Edge Function `agent-booker-outcome-report`), before saying goodbye. The verdicts are `confirmed`, `counter_offer` (with each offered time as a structured option, at most five), `declined`, `unreachable` (a person answered but nobody who books, or they asked a1 to hold and nobody came back), `machine` (a menu, a recording, a voicemail, hold music or a line where nobody speaks, and no person) and `wrong_number`. On a notice (cancellation, offer release, change declined, offer taken) it reports only `machine`, and on `offer_taken` also `declined` when the time the guest took is no longer free.

An answered booking call that ends without a report is unread: the engine counts it as no answer and calls again ([How a call ends](how-a-call-ends.md)).

### a1 leaves Mesita's number

Before it hangs up on a table the place just gave, on offered times the place is holding, and on a notice that leaves a table standing (`change_declined`, `offer_taken`), a1 says, without being asked: «Para cambiar o cancelar esta mesa, llamen a Mesita al más uno, seis dos ocho, dos nueve seis, cero siete uno cero, desde este teléfono del restaurante.» The number is Mesita's own line, spelled from the one constant that also dials (`MESITA_LINE`, `MESITA_LINE_SPOKEN`). It asks for the restaurant's own phone because that is the only one a3 serves. It never gives the guest's number, and never says it has it.

### What a1 decides alone

- **Inside or outside, which table, passing the notes on.** The call carries `seating` («adentro», «afuera», «en la barra», or empty for no preference) and the guest's notes, including allergies.
- **A time inside the guest's window.** When the guest gave a window (`window_from`/`window_to`; empty when the time is exact or the call moves a table), a1 takes any time inside it on the spot without asking anyone. `agent-booker-outcome-report` takes `confirmed_time` (HH:mm) and answers 422 `outside_window` to a time outside it (`judgeReportedTime` in `_shared/reservations/reservation-legs.ts`). A confirmed outcome moves `reserved_at` to the reported time.
- **Terms.** It may accept a table time limit or a tolerance and reports them as `terms`, stored as `confirmed_terms` and shown to the guest on the confirmed table.

### What a1 never accepts

A time outside the window, another day, a bar or shared table nobody asked for, a deposit, a card guarantee or a minimum spend. Those are options and the guest decides, even when the place names one after saying yes: a table offered only with a payment condition is a counter-offer, never "confirmed". On a counter-offer a1 asks the place to hold every offered time for a moment and says that not holding all of them is fine. A reservation carries no payment, so a1 never says a deposit is paid in the app. It never changes the party size or the name.

## a2, the confirmer

Switched off ([Calls to guests](../../future/guest-calls.md)). When it runs:

a2 waits for the guest to speak, then says «¡Hola! Le llamo de Mesita. ¿Hablo con {guest}?» and says nothing about the place, date or time until the guest confirms who they are: a reservation tells where someone will be and when. Then, by errand:

- **confirmation**: the place confirmed. a2 says it once and waits until the guest accepts that table, picks an offered option, or names another date or time; a yes to the name, or "what happened?", is not that decision; «yo no la pedí» cancels it. Tool: `a2_confirm_reservation` (`agent-confirmer-reservation-confirm`).
- **counter_offer**: the place offered other times; a2 reads them as they are and the guest picks one, asks for another time, or cancels (`a2_cancel_reservation`, `agent-confirmer-reservation-cancel`). A new time is never booked on the call: a2 says Mesita will call the place and confirm.
- **not_booked**: Mesita could not get the table. One sentence, an apology from Mesita, one reply from the guest, then the app for another time and goodbye.
- **cancelled_by_venue**: one fixed sentence with an apology, pointing to the app.
- **reminder**: the confirmed table's details.

A voicemail or a third person moves nothing: a2's tools fire only on an explicit answer from the guest.

## Rules all three keep

- Never give the guest's phone to the place, or anyone's number to anyone. Mesita relays in both directions, and the only number an agent may say is Mesita's own.
- A table is booked and looked up by the name typed on the reservation. The 8-digit reference code is secondary and comes from the tools; nobody on the line has to know it.
- A place changes its reservation phone or stops reservations in Business › Reservations, not on the phone.
- Only the reservations of the place or guest on the line; never confirm or deny anyone else's ([Who is calling](who-is-calling.md)).
- No money on the phone: no charges, refunds, balances, amounts or prices.

## What the agents know

Every agent's knowledge doc is the shared facts block (`facts.ts`, in Spanish) plus its own role lines, named with the knowledge version (`a1-kb-v<N>`, `KB_VERSION` in `index.ts`). The facts say what Mesita is (an app to discover places, reserve and pay), how a reservation works (day, time, 1 to 10 people, first and last name, notes; the place's Reservations switch and phone, Google's number when the owner set none; the phases the guest sees), who talks to whom, how to speak, and who is calling.

On money the facts say Mesita handles money only as prepayment, inside the app: a guest buys credits at a place (a voucher with a bonus, [Vouchers](../vouchers/README.md)) and pays a bill with them when the waiter scans their QR ([Pay bill](../pay-bill/README.md)); for a place, Mesita brings more customers and prepaid sales, and Premier shows it higher. The facts name the two voucher sizes on sale, chico and grande (Small and Big). The agents name no amount, price or plan on the phone, so a price change never makes them wrong; a product change is a `facts.ts` edit plus a `KB_VERSION` bump. `index.test.ts` fails if the knowledge names a retired product (App Payments, App Prepayments, House Credits, a waiter's code, cashback, Welcome; [Vocabulary](../vocabulary/README.md)) or the word "ticket".
