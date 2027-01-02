# Agents

Mesita has two product agents, **Enricher · Reservationist**. A guest knows one name, **Mesita**, who calls a place. The other names stay in code.

- **Mesita** (the AI) — the name on every phone call and on the Reserve page («¡Hola! Soy Mesita»). It has no name of its own; say "Mesita's AI agent" where it must be told apart from the company.
- **Enricher** — gathers what the world knows about a place and writes its profile. It runs on Render (`render/`) and is configured on the admin console's Enricher page. [Enrichment](../enrichment/README.md). Two named agents run inside it:
  - **Scout** — step 2 (Serp): a Perplexity agent that writes a summary of what the web says about the place (identity, vibe, reputation, signature dishes, press). Soft context only: never a fact, a rating or a price, and never shown to a guest (`render/src/scout.ts`).
  - **Resolver** — step 3 (Links): a Perplexity agent that picks the one official channel URL per field from the candidates, or none. Never a review site, ranking, guide, directory or aggregator. Its message is built in `render/src/links-resolver.ts`; `render/src/links.ts` runs the call.
- **Reservationist** — the code name of the ElevenLabs voice agent that phones a place to book a table; its tools are the `agent-*` functions. [Voice agent](../voice-agent/README.md).
