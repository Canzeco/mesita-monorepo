# Agents

Three product agents — **Enricher · Memo · Reservationist**.

- **Enricher** — gathers what the world knows about a place (routes `/enricher-config`, `admin-config-get` / `admin-config-update`). Two named agents run inside it:
  - **Scout** — step 2 (Serp). A Perplexity agent that writes the SERP Summary: identity, vibe, reputation, signature dishes, press. SOFT context only — never a fact, a rating or a price, and never shown to a guest; the Resolver and the Presentation read it
  - **Resolver** — step 3 (Links). A Perplexity agent that resolves the ONE official channel URL per field from the Firecrawl candidates, or null. Lenient, but never a review site, ranking, guide, directory or aggregator
- **Memo** — the code name of the Chat agent, whom guests know as **Mesita** (Chat). PASSIVE: it advises and never writes
- **Reservationist** — phones places to book tables. On the phone and on screen it is **Mesita**
- **Mesita** (the AI) — the one name a guest or a place hears or reads for the agent, in the chat, on the Reserve page and on every call: «¡Hola! Soy Mesita». It has no name of its own; say "Mesita's AI agent" where it must be told apart from the company. The code names Memo and Reservationist stay in code
- **MCP agent** and **Ojo** — not built; no agent writes for a consumer outside the app
