# Future

**The systems Mesita might build, or bring back.** One file each, with the whole story: what it is, how it would work for each person, what already exists in the code, what is missing, why it waits and how to bring it. Nobody is offered any of this today. What is live is in [Docs](../README.md), never here.

A file here is a plan and a memory, not a promise. A line marked **Suggestion** is the writer's, not Pato's. An open question is one nobody has answered.

## What Mesita must give a place, and does not yet

> **EMPTY TABLES BECOME LIQUIDITY AND CUSTOMERS.**

This must be the value Mesita gives a place. **It is not true today** (Pato, 2026-12-22). What Mesita says today is "Get discovered and get prepaid." (Pato, 2026-12-28). [Empty tables](empty-tables.md) holds why, the balance behind it, and what would make it true.

## The list

Four states, and Mesita Go, which is being built. **Built, switched off:** the code is in the repo and works; a switch hides it. **Designed, not built:** how it should work is decided, and there is no code to switch on. **Built, then removed:** it was live, its code was deleted, and git still has it. **Idea:** a sentence or two, with the design still to do.

### For guests

| System | State | What it waits for |
| --- | --- | --- |
| [Mesita Line](mesita-line.md), the universal booker | Built, then removed | A faster call, and booking at any restaurant |
| [Calls to guests](guest-calls.md) | Built, then removed | Guests who miss news in the app, or booking by phone |
| [Memo chat](memo-chat.md) | Built, switched off | Life after the first launch, when guests have places to ask about |
| [Mesita One](mesita-one.md) | Built, switched off | A limit of its own, and guests who reach the free one |
| [Mesita Stories](mesita-stories.md), credits for a Story | Designed, not built | Nothing: superseded by [the Story stamp](../rewards/story-stamp.md) on the Rewards card, whose build is MESITA-7771; kept for what the removed builds teach |
| [Loyalty cards](loyalty-cards.md): credits on the Rewards card, and a price to drop the Mesita line | Designed, not built | [Rewards](../rewards/README.md), the visits card, built and switched on first |
| [Mesita Go](mesita-go.md): one website to finish one task from a link, with a page per door: [Premier](go-premier.md), [vouchers](go-vouchers.md), [gifts](go-gifts.md), [Add a Place](go-add.md), [reservations](go-reservations.md) | Approved, being built | Each door in its turn; vouchers, gifts and reservations also wait for a sender of email |
| [Events](events.md) | Designed, not built | Someone to enter the events, then an engine |
| [MCP connector](mcp-connector.md) | Idea | Demand, and a design |
| [Portuguese](portuguese.md), a third language | Built, then removed | A city where people read Portuguese |

### For places

| System | State | What it waits for |
| --- | --- | --- |
| [Mesita Business, what is still to build](business-console.md): Google, Developers, Capital, Card | The menu is built; its Coming soon pages are not | An issuer for Card; Mesita Capital |
| [Mesita Business, the phone app](business-phone-app.md) | Paused: built, never released (MESITA-8132) | Pato ends the pause; then level with the website and opened to places |
| [Express Website](express-website.md), one template filled from the profile | Designed, not built | The loyalty card, and a domain a place can buy inside Mesita Business |
| [Billing](billing.md), one page for what the place pays Mesita | Idea | A second thing to sell a place, beside Premier |
| [Google Business Profile](google-business-profile.md), links from Google to Reserve and to vouchers | Idea | What Google allows, read in its own rules |
| [Ads run by Mesita's AI](place-modules.md#ads-run-by-mesitas-ai), for a monthly fee | Idea | Set aside on 2026-12-22 as too much for now |
| [Place modules](place-modules.md): Smart Menu, capital, agents, orders, reservations, CRM, terminal, POS | Idea | One of them chosen and designed |
| [Business API, MCP and POS integration](business-api-and-pos.md) | Idea | A first place or POS that asks for it |
| [Organizations](organizations.md), one holder for an owner's places and one team | Built, then removed | Owners who run several places; credit stays per place even then |
| [Special vouchers](special-vouchers.md): the screens, the automatic return of Mesita's share, a kind filter, a pricing editor, continuous amounts, route C | Built, switched off (the server); the rest designed or an idea | Stripe's answer on the application fee, then the Admin, Business and guest screens |

### For the company

| System | State | What it waits for |
| --- | --- | --- |
| [Email migration](email-migration.md) to mesita.ai | Designed, not built | A day to do it |
| [Discovery favours unsold credit](discovery-unsold-credit.md): a lift in the score while Mesita still has unsold credit at a place | Designed, not built; it ships at 0 | Special vouchers switched on, and the guest's screens for them |
| [If Google cuts Mesita off](google-cutoff.md): what is held from Google, a second source per field, photos first | Idea, with a plan | A lawyer's reading of Google's terms, and a count of the photos that are Google's |

## What is not here, on purpose

- **VIP** is gone for good (Pato, 2026-12-17). No file plans it, and no plan here may depend on it.
- **Premier, Gift Credits, Social and the Instagram handle** are part of the product. They are in [Docs](../README.md).
- **Small gaps inside a live system** stay in that system's Docs, for example [what reservations do not do yet](../reservations/not-built.md) and [what the money side does not have](../credits/not-built-and-gone.md), which also holds the MX$10,000 voucher that may return.

## How a system leaves this folder

1. Pato decides to build it or bring it back. It gets a Linear issue.
2. The work is done like any other change. Its pages in `docs/` say how it works now.
3. The same pull request deletes its file here and its row above. A system is never in both places as live and as future.

A system dropped for good loses its file too. If the reason matters, one line goes in the Docs of the nearest system.

## How a file here is written

- One file a system, in plain words, under 2,000 words. The names are `FUTURE` in `scripts/sync-rules.ts`; a new system adds its name there and its row here.
- When a system is already built, its mechanics stay in `docs/`. The file here tells the whole story and links them, so a fact is kept once.
- No invented numbers or dates. No personal data: this repo is public.
