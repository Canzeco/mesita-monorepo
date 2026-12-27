# Business API, MCP and POS integration

**State: idea.** What was written down is the title, and a note that perhaps the whole thing could be built in one prompt with a strong AI model. This file sets out what it would mean. Everything past that title is a description of the gap, not a decision.

## What it is

Three ways for a restaurant's own systems to talk to Mesita.

| Part | Who uses it | In one line |
| --- | --- | --- |
| **Business API** | A developer, or another company's software | A documented way for a program to read and change a place's data on Mesita |
| **Business MCP** | The owner's AI assistant | The same, for an assistant: "How many people saw us this week?", "Change Sunday's hours" |
| **POS integration** | The restaurant's point of sale | Mesita and the cash register know the same bill |

The guest's own connector is another system: [MCP connector](mcp-connector.md). A point of sale made *by* Mesita is another one too: [Place modules](place-modules.md). This file is about connecting to the one a restaurant already has.

## An API or an MCP server for the POS

Pato, 2026-12-26: Mesita will have to offer "either an API or an MCP" to connect with the other points of sale, to be discussed later. Nothing is decided. **Suggestion:** an API, and the MCP server afterwards on top of it.

- **A POS is a program, not an assistant.** It sends the same request every time and expects the same answer. That is what an API is for. MCP is made for an AI assistant that reads a list of tools and chooses one; a restaurant's register does not work that way.
- **A POS must be told things.** When the guest pays, the check has to close on the register. That is a message Mesita sends out (a webhook), which belongs to an API and not to MCP.
- **Money needs exact rules.** A bill sent twice must count once, and a wrong amount must be refused the same way every time. An API can promise that; an assistant choosing tools cannot.
- **The MCP server costs little once the API exists.** It is the same functions under the same keys and rules (step 5 below), for the owner's assistant and for a POS company that builds with AI.

So the POS connection is the API. The MCP server serves the owner's assistant, and is not how a register connects.

## How it would work

### The owner

- Opens a page in Mesita Business and creates a key, or allows a named program or assistant.
- Chooses the place and what it may do, for example read only.
- Sees what is connected, and can cut it off.

### The waiter

With a POS connected, the waiter would stop typing the bill twice. Today they scan the guest's QR and type the bill and the tip on their phone ([Pay bill](../pay-bill/README.md)). Connected, the amount comes from the POS, and the payment goes back to it, so the check closes on both sides.

### The guest

Sees the same bill as now, with fewer typing mistakes. If the POS shares the items, the guest could see what they ordered.

## What exists today

- **No public API, no keys, no MCP server and no POS connection.**
- **The doors inside.** Mesita Business works through the `business-*` functions. Each checks who is asking and their role at that place ([Functions](../functions/README.md)). They accept a signed-in person only, never a program.
- **Roles.** Owner, editor and viewer, per place ([Managers](../managers/README.md)). A key could carry one of them.
- **A bill on Mesita.** One record from open to paid, which is what a POS would be joined to.

## What is missing

1. **An identity for a program.** A key or a permission tied to one place, with limits, that can be ended and leaves a record of what it did.
2. **A promise.** The functions change whenever the product does. A public API has to stay the same, or change with notice. That is a cost for ever, not only on the day it is built.
3. **Documentation** for people outside Mesita.
4. **Messages out.** A system that connects wants to be told when a bill is paid or a table is booked.
5. **The POS side.** Each POS has its own way in, its own rules and often its own approval. Which ones the first places use is not known.

## The main risks

- **Money.** Changing a bill, a credit or a payment from outside could cost a place or a guest real money. **Suggestion:** the first version reads, and changes only the profile.
- **Guests' data.** A place sees little about a guest today, by design. A key must never show more than the screen does.
- **The POS is the larger job.** The API and the assistant's tools can reuse the functions that exist. A POS depends on another company.

## Why it waits

It is out of the MVP (Pato, 2026-12-17). Nobody has asked for it yet. The website covers what an owner does, and the first places can type a bill.

## When to bring it back

- **The API or the assistant's tools:** when a place with many branches, or a company that serves restaurants, asks.
- **The POS:** when places say that typing the bill is what stops them from taking payments on Mesita, and several of them use the same POS.

## Steps to build it

1. Ask the active places which POS they use, and what they would connect.
2. Pick one use, and write what it may read and change.
3. Design the key, its limits and its record. Review it for security.
4. Open a small set of functions with a version number, and write their pages.
5. Put the assistant's tools on top of the same set, so there is one set of rules.
6. For the POS, connect one system at one place, and only then a second.

A strong AI model may well write the code quickly. The decisions above are what takes the time.

## Open questions

- Which of the three comes first? For the POS, an API or an MCP server: the suggestion above is the API, and Pato has not decided.
- Which POS do the first places use?
- Is it free, or part of Premier?
- Does it work for one place at a time, or for a group of branches with one key?
- Who answers when a connected system breaks at dinner time?

## Where the detail lives

[Functions](../functions/README.md) · [Managers](../managers/README.md) · [Pay bill](../pay-bill/README.md) · [Mesita Business](../business-app/README.md).
