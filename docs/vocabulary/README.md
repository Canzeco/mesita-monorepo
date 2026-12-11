# Vocabulary

The house words: one word for one thing, used the same way in copy, in code and in conversation. Each entry gives the word on the left and, on the right, what it means and where it lives: the screen that shows it, the table or the Edge Function that holds it. If a word is not here it is not a Mesita word, and the [Banned](banned.md) list says what to write instead of the words Mesita retired.

Three habits keep the words straight. **Copy and code may differ, on purpose:** a guest reads "guest", the code says `consumer`; a guest reads "Like", the routes say `saved`. Stored keys, applied migrations and code identifiers keep older names (`prepay`, `cashback_defaults`, `loyalty_cards_contracts`), and the entry says so, but nobody writes the old word in new copy. **Every amount carries its currency** (MX\$, US\$). **Mechanics live in their own folder:** this folder defines a word in a line or two and links to the system that explains it. The list of systems is [docs/README.md](../README.md); the business itself (Core) is in Notion and holds no word list.

Translations follow the glossary in `assets/i18n/glossary.json` ([Languages](../languages/README.md)). Banned words in human-facing strings are caught by `scripts/vocabulary-ratchet.ts`, run by `deno task test:rules`.

## Topics

- [Products](products.md)
- [People](people.md)
- [Apps and tabs](apps-and-tabs.md)
- [The place](the-place.md)
- [Place states](state.md)
- [Discovery](discovery.md)
- [Money](money.md)
- [Reservations](reservations.md)
- [Tickets and visits](tickets-and-visits.md)
- [Agents](agents.md)
- [Everything else](everything-else.md)
- [Banned](banned.md)
