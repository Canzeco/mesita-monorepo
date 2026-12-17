# MCP connector

**State: idea.** There is no code. The only trace in the product is a Soon label on the hidden Mesita One page.

## What it is

A guest's own AI assistant, such as Claude or ChatGPT, talks to Mesita directly. The guest says "book me a table at Pinto tomorrow at 9" to the assistant they already use, and it happens on Mesita, under their account.

MCP (Model Context Protocol) is the common way to give an AI assistant tools from another service. A connector is Mesita's list of tools, published so those assistants can use it.

This file is the **guest's** connector. One for restaurants is in [Business API, MCP and POS integration](business-api-and-pos.md).

## How it would work

### The guest

1. Has Mesita One. The connector was planned as a perk of that plan ([Mesita One](mesita-one.md)).
2. Adds Mesita to their assistant, and signs in to their Mesita account to allow it.
3. Asks in their own words. The assistant can:
   - search places;
   - check the guest's credits;
   - book tables.
4. Can take the permission away at any time.

### The place

Nothing changes. A table asked for by an assistant is an ordinary reservation, and Mesita phones the place as always.

## What exists today

No connector, no public address and no way for an outside program to sign in as a guest. But most of what it would call is already built, because Memo, Mesita's own chat, needed the same things ([Memo chat](memo-chat.md)):

| The assistant wants to | Already in the code |
| --- | --- |
| Find a place by name, by kind or near somewhere | Memo's tools `find_place`, `search_places`, `find_area` |
| Read a place, and check a day and time | `read_place`, `check_time` |
| Read the guest's reservations | `my_reservations` |
| Book, change or cancel a table | The doors the app uses: `consumer-reservation-create`, `-update`, `-cancel` |
| Read the guest's credits | The app's wallet reads; Memo has no tool for it |

Memo's tools are in `supabase/supabase/functions/_shared/discovery/chat-tools.ts`. They already limit what a model may see: never the number Mesita calls to book, never owners, never another guest ([The tools, and what the model may see](../docs/chat-agent/tools.md)). A connector should keep the same limits.

## What is missing

- The server that speaks MCP, at an address of its own.
- **Sign-in for an outside program.** The guest allows it, sees what it may do, and can take it back.
- A rule for actions. In Memo the model only proposes, and the guest's tap on a card books. An outside assistant has no Mesita card, so something else must be the guest's yes.
- Limits of its own for each guest, so a looping assistant cannot search all day or ring restaurants.
- A page on mesita.ai with how to add it, and a page in the app that lists what is connected.
- Listing it in the assistants' own directories, where each one asks for a review.

## The main risk

**A booking makes a real phone ring.** Mesita calls the restaurant for each table. A mistaken or repeated request from an assistant costs a call and a place's patience. The limits that protect the app (the monthly and daily caps, one live table per place, the place's hours) must apply here exactly as they do there.

Money is the second risk. The plan says *check* credits. It does not say buy, send or spend them. **Suggestion:** the first version never moves money.

## Why it waits

It is out of the MVP (Pato, 2026-12-17). It serves guests who both use an assistant every day and book often, and Mesita does not have many yet. It is also sold with Mesita One, which is off.

## When to bring it back

When Mesita One opens, or when guests ask for it. **Suggestion:** start with the search tools only. They need no sign-in, they cannot do harm, and they show whether anyone uses them.

## Steps to build it

1. Decide the tools of the first version and what counts as the guest's yes.
2. Design the sign-in and the permission page. Review it for security before any code ships.
3. Build the server on Memo's tool code, so there is one set of rules.
4. Add limits and a record of every call made.
5. Try it with two or three assistants.
6. Write its pages in `docs/`, open it, and submit it to the directories.

## Open questions

- Is it only for Mesita One, or is search free for everyone?
- What is the guest's yes: the assistant's own confirmation, or a push from Mesita they must accept?
- Which assistants first?
- Does it also cover buying credits or paying a bill, one day?

## Where the detail lives

[Chat agent](../docs/chat-agent/README.md) · [The tools](../docs/chat-agent/tools.md) · [Reservations](../docs/reservations/README.md) · [Plan](../docs/consumers/plan.md).
