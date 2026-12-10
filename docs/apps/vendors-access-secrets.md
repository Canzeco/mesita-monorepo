# F. Vendors, access and secrets

**Names only, never values.** One human holds every console: Pato. Agents reach a vendor only through an MCP connector or a CLI signed in on his Mac, never a login of their own. A credential lives in exactly one place: Supabase Edge Function secrets (read on each call, so a new value works on the next one), Vercel project env, or a GitHub Actions secret.

| Vendor | Does | Credential names, where they live | Console · agent door | Bills |
| --- | --- | --- | --- | --- |
| Supabase (project `Mesita`, `yjalywfzdelacdzccpgb`, us-west-2) | database, Auth, Storage, Edge Functions | EF secrets set by the platform: `SUPABASE_URL` · `SUPABASE_ANON_KEY` · `SUPABASE_PUBLISHABLE_KEYS` · `SUPABASE_SECRET_KEYS` · `SUPABASE_SERVICE_ROLE_KEY` · `SUPABASE_JWKS` · `SUPABASE_DB_URL`. GitHub Actions: `SUPABASE_ACCESS_TOKEN`. Twilio and Google sign-in settings: dashboard only. | Pato: dashboard · agents: Supabase MCP, `supabase` CLI | yes |
| Vercel (team canzeco) | hosts web-admin, web-business, web-landing and web-service (§E) | per-project env: `NEXT_PUBLIC_SUPABASE_URL` · `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` · `NEXT_PUBLIC_GMP_KEY` · `NEXT_PUBLIC_SITE_URL`. Deploys through the GitHub app; the one Vercel token is the Actions secret `VERCEL_TOKEN`, read by `pipeline-audit.yml`. Builds on Node 22 + pnpm 11.1.2, same as CI: each app's `package.json` pins `engines.node` and `packageManager`, which override the project's Node setting (24.x); `.nvmrc` is ignored by Vercel (MESITA-2397). | Pato: dashboard · agents: Vercel MCP | yes |
| GitHub (org Canzeco) | the repo, Actions, the `main` ruleset, Dependabot, secret scanning; apps: Vercel, Supabase (Preview), Cursor (the Approval and Security agents), Linear | Actions secrets `SUPABASE_ACCESS_TOKEN`, `VERCEL_TOKEN` (`pipeline-audit.yml`) and `LINEAR_API_KEY` (`pipeline-audit.yml`, `deploy-watch.yml`); `gh` signed in on Pato's Mac | Pato: owner · agents: `gh` | plan unrecorded |
| Twilio | SMS sign-in codes (+1 628 278 4122); the Reservations Agent's voice numbers | EF secrets: `TWILIO_ACCOUNT_SID` · `TWILIO_AUTH_TOKEN` · `ELEVENLABS_CONSUMER_FROM_NUMBER`; the same SID and token again inside hosted Auth | Pato: console · agents: Twilio MCP | per message and minute |
| ElevenLabs | the Reservations Agent's voice (📞 Reservations) | EF secret `ELEVEN_KEY`; code also reads `ELEVENLABS_AGENT_ID` · `ELEVENLABS_FROM_NUMBER` · `ELEVENLABS_ALLOW_OVERRIDES`, unset (defaults apply) | Pato: dashboard | yes |
| Google Maps Platform | Places, Nearby, Autocomplete, Maps (🧭 Discovery meters the spend) | EF secret `GMP_KEY`; browser key `NEXT_PUBLIC_GMP_KEY` (Vercel) | Pato: Google Cloud console | per request |
| OpenAI | Memo, embeddings, enrichment (Configurations › Models) | EF secret `OPENAI_KEY` | Pato | per token |
| Perplexity | enrichment research (Configurations › Models); Memo has no web leg | EF secret `PERPLEXITY_KEY` | Pato | per request |
| Apify | scraping during enrichment, and the Single Place Google review list | EF secret `APIFY_KEY` | Pato | per run |
| Firecrawl | link candidates for enrichment (function 3, Links); a miss returns no links | EF secret `FIRECRAWL_KEY` | Pato | per page |
| Resend (email) | the owner's credit-line decision email (Docs › Credits, Request a credit line); the one sender `_shared/integrations/email/email.ts` | EF secrets `EMAIL_API_KEY` (the provider's key) · `EMAIL_FROM` (the sender, e.g. `Mesita <hola@mesita.ai>`); unset today, so nothing is sent and each decision logs a skip (MESITA-5713) | Pato: dashboard | per email past the free tier |
| Instagram · Facebook | links only: the guest types a handle, enrichment scrapes; no Instagram API credential exists | none | — | no |
| DNS and registrar for [mesita.ai](http://mesita.ai) | unrecorded | none in the repo | Pato | yearly |
| Stripe | Connect accounts for places, voucher and Pay Bill payments, Premier checkouts (Docs › Credits) | EF secrets `STRIPE_*` (keys and webhook secrets); the switches `STRIPE_MODE` and `STRIPE_ALLOW_LIVE` only Pato flips | Pato | per payment |
| Expo (EAS) · Sentry · Apple Developer · Google Play | build, ship and watch the phone app (A2 §11) | the bundle's public `EXPO_PUBLIC_*` config (Supabase URL and publishable key, Sentry DSN, Maps keys); the App Store Connect key is stored in Expo | Pato | plans and yearly fees |
| Linear (workspace canzeco) · Notion | the ledger · Core (business and vision; Rules and Docs live in the repo) | Linear: Actions secret `LINEAR_API_KEY` (`pipeline-audit.yml`, `deploy-watch.yml`) and EF secrets `LINEAR_API_KEY` · `LINEAR_TEAM_ID` · `LINEAR_ASSIGNEE_ID` (`cron-adds-alarm` files an issue; without the key it files nothing). Notion: no token anywhere | Pato · agents: Linear MCP, Notion MCP | yes |
| Agent platforms | Anthropic Claude · OpenAI Codex and ChatGPT · Cursor | each its own account, outside the product | Pato | yes, outside product cost |

**Rotation.** None has ever been recorded and there is no schedule. To rotate: set the new value in the one place named above, then redeploy (Vercel env) — Edge Function secrets need no deploy. Log the date and the name, never the value, in a `decision:` comment on an Ops & maintenance issue.

**Cost.** Nothing tracks spend. The Bills column is the list to track; amounts go in a monthly Rules project status update, never on this page.

History: until 2026-12-07 this page also carried the web guest app's call log, the guest-pays-alone form and Owner Money (MESITA-3040, MESITA-3709); that app is deleted (MESITA-6289) and the phone app (A2) carries the guest side.
