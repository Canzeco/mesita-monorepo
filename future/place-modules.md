# Place modules

**State: ideas.** Ten products for restaurants that Mesita Business already names as Coming. None has a design, a price, a date or any code behind it.

## Where they are shown

In Mesita Business, **All products** (`/places/<id>/all`) lists what a place can use today and, under it, these ten with a grey Coming box. They are words only: no link, no form, no sign-up.

- The names are in `apps/web-business/src/app/(console)/places/[id]/all/ProductCatalog.tsx`.
- The sentences are under `future` in `apps/web-business/src/i18n/locales/all/en.json`, and in the Spanish and Portuguese files beside it.

A guest sees one of them too: the **Menu** tab of every place describes Smart Menu and ends in "Coming soon".

## The ten at a glance

| Product | In one line | Joined to |
| --- | --- | --- |
| Smart Menu | A menu the guest can ask, order from and pay on | Express Website, Orders, POS |
| Express Website | The place's own website, made from its profile | Smart Menu |
| Mesita Capital | Cash today for credit spent later | Credits |
| Marketing Agent | AI that makes, posts and advertises content | The place's profile |
| Answering Agent | AI that answers every channel | Orders, Reservations |
| Orders Management | One queue for every order | Smart Menu, delivery apps |
| Reservations Management | One calendar for every booking | Mesita's reservations |
| Mesita CRM | One record for each guest | Everything above |
| Mesita Terminal | A card device joined to the bill | Pay Bill |
| Mesita POS | The point of sale itself | Smart Menu, Terminal |

## Smart Menu

**What it is.** An interactive menu, built by AI from a photo, a file or a website, approved by the place and hosted on Mesita.

**How it would work.** The guest opens it from a QR code or a link, with no account. They see photos and videos of the dishes, ask the AI about ingredients or calories, and order and pay, at the table, for takeaway or from anywhere.

**What exists.** A place can have stored menus, and the phone's Menu tab lists them as files ([The place screen](../docs/mobile-app/place-screen.md)). There are no dishes as data, no ordering, and no payment without the app.

**Open.** Who corrects a wrong price or allergen the AI read? An allergen mistake can hurt someone.

## Express Website

**What it is.** A website on the place's own domain, made from its Mesita profile, with the same menu, hours and photos. The owner changes it by asking. Ordering and reservation buttons already work.

**What exists.** The profile, and each place's public page on mesita.ai ([Guest web](../docs/guest-web/README.md)).

**Open.** Who buys and renews the domain, and what happens to the site if the place leaves?

## Mesita Capital

**What it is.** Cash for the place today. It sells Mesita an agreed amount of future credit at a discount. Mesita gives that credit to guests, who spend it over time, so the money brings visits with it.

**What exists.** Credits and credit lines, which already count what a place owes in food ([Credits](../docs/credits/README.md), [Credit lines](../docs/credit-lines/README.md)). Today guests pay for that credit and Mesita never holds the money.

**A warning already written down.** The MX$10,000 voucher was a small version of this, and Pato took it out. The places that want cash most are the ones likeliest to close ([Why it left](../docs/credits/not-built-and-gone.md#out-of-the-mvp-may-come-back-the-mx10000-50-voucher)). Here Mesita's own money is at risk.

**Open.** Where does the money come from? Is it a loan under the law? Both come before any code.

## Marketing Agent

**What it is.** It connects to Google and Meta, and uses Higgsfield to turn the place's profile into AI photos and videos. The owner creates the content, posts it and pays to boost it, all from one place.

**What exists.** The place's profile and photos. No connection to a place's Google or Meta account.

**Open.** Does the owner approve every post? AI pictures of food that is not what arrives at the table would mislead guests.

## Answering Agent

**What it is.** Agents on the place's phone, WhatsApp and text messages that know its hours, menu and bookings. They turn questions into orders and bookings, so the staff get clear information instead of scattered calls.

**What exists.** Mesita's own phone agents ([Voice agent](../docs/voice-agent/README.md)). They speak for Mesita, on Mesita's number. This one would speak for the restaurant, on the restaurant's number. Mesita sends and receives nothing on WhatsApp today.

**Open.** When does it pass the call to a person?

## Orders Management

**What it is.** One queue for every order, marked by where it came from: Mesita's guests, the place's website and agents, Uber Eats and Rappi. Staff manage status, preparation time, cancellations and sold-out dishes, and see the day's delivery sales.

**What exists.** Nothing. Mesita takes no orders.

**Open.** Will Uber Eats and Rappi give access? Without them it is a queue of one.

## Reservations Management

**What it is.** One calendar for every booking, marked by where it came from, including other booking systems, kept in step so no table is booked twice. It handles free tables, confirmations, reminders, changes and cancellations, each tied to its guest.

**What exists.** Mesita asks for each table by phone, and the place keeps its own book. Mesita Business has only the switch and the phone number, with no list of bookings ([Not built](../docs/reservations/not-built.md)).

**Why it matters.** It would tell Mesita which tables are free, which neither the app nor [Memo](memo-chat.md) knows today, and make many phone calls unnecessary.

**Open.** Will staff keep it up to date? A calendar that is wrong is worse than a call.

## Mesita CRM

**What it is.** One record for each guest, made from every booking, order, visit and payment, with notes, tags and preferences, so staff know who is at the door. The place writes to guests on WhatsApp, text or email from that record, and every message is kept.

**What exists.** Activity › Customers, a simple list ([Mesita Business](../docs/business-app/README.md)).

**Open.** What has the guest agreed to share, and to receive? Today a place sees very little about a guest, on purpose. This needs the privacy rules and the lawyer first.

## Mesita Terminal

**What it is.** A card device joined to the Mesita bill. The guest taps or inserts their card at the counter or the table. Staff see the result on the right ticket, and online and in-person payments are counted in one place.

**What exists.** Pay Bill, where the guest pays in the app or in cash ([Pay bill](../docs/pay-bill/README.md)).

**Open.** Which device, who pays for it, and does Stripe offer it for these accounts in Mexico?

## Mesita POS

**What it is.** The point of sale itself: take orders, follow the kitchen and close bills, connected to the Smart Menu. Counter, table and online sales share the same guests and payments.

**What exists.** Nothing.

**The other road.** Connect to the POS a place already has: [Business API, MCP and POS integration](business-api-and-pos.md). **Suggestion:** try that first. Replacing a restaurant's POS is the hardest sale on this list, and it must work every night without fail.

## Which one first

Not decided. **Suggestion:** Smart Menu. It is the one guests already read about, and four others lean on it: the website, the orders, the POS and an agent that knows the menu. Reservations Management is the other candidate, because free tables would improve what is already live.

## Steps to start one

1. Pato picks one, and says who it is for and what it costs.
2. Ask five places how they do that job today.
3. Give it its own file in this folder, with a design, and take its section out of here.
4. Build the smallest version that one place would use every day.
5. When it ships, its page goes in `docs/`, its tile moves from Coming to current, and its file here goes.

## Where the detail lives

[Mesita Business › General and All products](../docs/business-app/general.md) · [The place screen](../docs/mobile-app/place-screen.md) · [Business API, MCP and POS integration](business-api-and-pos.md).
