# Vendors, access and secrets

Which outside service does what for Mesita, where each one's credentials live, and who can reach it. **Names only, never values.** One human holds every console: Pato. Agents reach a vendor only through an MCP connector or a CLI signed in on his machine, never a login of their own.

## Where a credential lives

A credential lives in exactly one of these places:

- **Supabase Edge Function secrets.** Read on each call, so a new value works on the next call with no deploy.
- **Vercel project environment**, per web app ([Where Mesita runs](environment.md#what-each-web-app-reads)). A change needs a redeploy.
- **Render workflow environment**, for the Enricher.
- **GitHub Actions secrets**, for the workflows.
- **Expo**, for the phone app's store keys. The app bundle itself holds only public config (`EXPO_PUBLIC_*`): the Supabase URL and publishable key, the Sentry DSN, the Maps keys. No secret is ever in the app.

## The vendors

| Vendor | Does | Credential names and where they live | Console · agent door | Bills |
| --- | --- | --- | --- | --- |
| Supabase (project `Mesita`, `yjalywfzdelacdzccpgb`, us-west-2) | database, Auth, Storage, Edge Functions, Realtime | EF secrets set by the platform: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWKS`. EF secrets set by Pato: `PHONE_HASH_KEY` (keys every hashed rate-limit subject), `GO_SERVER_SECRETS` (Mesita Go's server, one value or two; the same as Vercel's `GO_SERVER_SECRET`), `SCAN_TOKEN_SECRET` (signs Pay Bill scan tokens; falls back to the service key), `REWARD_CARD_SECRET` (signs the code on a Rewards card; no fallback, and changing it ends every code: [Rewards: the doors](../rewards/doors.md#the-cards-code)), the wallet passes' five, not set yet: `APPLE_PASS_CERT_PEM`, `APPLE_PASS_KEY_PEM`, `APPLE_WWDR_CERT_PEM`, `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SERVICE_ACCOUNT_JSON` ([The card in a wallet](../rewards/wallet-passes.md#setting-it-up)), `MOBILE_MIN_CONTRACT` (the lowest phone-app contract the functions accept), `MOBILE_MIN_CONTRACT_WALLET` (the same for Mesita Wallet; not set). Actions secret: `SUPABASE_ACCESS_TOKEN`. Hosted Auth settings, Twilio and Google sign-in included: dashboard only. | Pato: dashboard · agents: Supabase MCP, `supabase` CLI | yes |
| Vercel (team canzeco) | hosts the web apps | per-project env (names in [Where Mesita runs](environment.md#what-each-web-app-reads)). Deploys through the GitHub app. No Actions secret: Pato declined `VERCEL_TOKEN` (2026-12-11, MESITA-5820), and none is needed: `pipeline-audit.yml` and `deno task main-health` read the commit statuses the Vercel GitHub app writes. | Pato: dashboard · agents: Vercel MCP, `vercel` CLI | yes |
| GitHub (org Canzeco) | the repo, Actions, the `main` ruleset, Dependabot, secret scanning | Actions secrets `SUPABASE_ACCESS_TOKEN` (supabase deploy, agents deploy, deploy watch, pipeline audit), `LINEAR_API_KEY` optional (pipeline audit, deploy watch; Pato declined it 2026-12-11, MESITA-5820); `gh` signed in on Pato's machine | Pato: owner · agents: `gh` | plan unrecorded |
| Render | runs the Enricher's workflow | EF secret `RENDER_KEY` (starts runs; `RENDER_API_KEY` is the older name, still read). The workflow's own env: `SUPABASE_URL`, `ENRICH_WRITE_KEY` (also an EF secret: the bearer the `internal-enricher-*` functions check), `OPENAI_KEY`, `PERPLEXITY_KEY`, `APIFY_KEY`, `FIRECRAWL_KEY`, `GMP_KEY` | Pato: dashboard · agents: Render MCP | yes |
| Twilio | SMS sign-in codes; the voice numbers the agents use | EF secrets `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGE_SERVICE_SID` (the Messaging Service that texts codes), `TWILIO_VERIFY_SERVICE_SID` (optional: set, codes go through Twilio Verify instead), `SEND_SMS_HOOK_SECRET` (the Auth Send SMS hook, [Sign-in](../sign-in/text-message.md)); the same SID and token again inside hosted Auth | Pato: console · agents: Twilio MCP | per message and minute |
| ElevenLabs | the voice agents that phone places and answer them ([Voice agent](../voice-agent/README.md)) | EF secrets `ELEVENLABS_KEY` (`ELEVEN_KEY` also read), `ELEVENLABS_WEBHOOK_SECRET`; optional `ELEVENLABS_AGENT_ID` and `ELEVENLABS_FROM_NUMBER` (defaults apply when unset); `ELEVENLABS_CONSUMER_FROM_NUMBER`, a legacy inbound line nothing dials from | Pato: dashboard · agents: ElevenLabs MCP | yes |
| Google Maps Platform | Places, Nearby, Autocomplete, Maps | EF secret `GMP_KEY`; browser key `NEXT_PUBLIC_GMP_KEY` (Vercel); the phone's Maps keys, restricted to the app's ids | Pato: Google Cloud console | per request |
| OpenAI | the AI jobs: chat, embeddings, enrichment | EF secret `OPENAI_KEY` | Pato | per token |
| Perplexity | research during enrichment | EF secret `PERPLEXITY_KEY` | Pato | per request |
| Apify | scraping during enrichment, and Google review lists | EF secret `APIFY_KEY` | Pato | per run |
| Firecrawl | link candidates during enrichment | EF secret `FIRECRAWL_KEY` | Pato | per page |
| Foursquare | matching a place at creation and Deep Update, and its popularity | EF secret `FOURSQUARE_KEY` (`FOURSQUARE_SERVICE_KEY` and `FSQ_SERVICE_KEY` also read) | Pato | per request |
| Stripe | Connect accounts for places, voucher and Pay Bill payments, Premier checkouts ([Stripe Connect](../stripe-connect/README.md)) | EF secrets `STRIPE_SECRET_KEY_TEST`, `STRIPE_SECRET_KEY_LIVE`, `STRIPE_PUBLISHABLE_KEY_TEST`, `STRIPE_PUBLISHABLE_KEY_LIVE`, `STRIPE_PLATFORM_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`; for payouts to people, not set yet, `STRIPE_PAYOUTS_KEY_LIVE` and `STRIPE_PAYOUTS_WEBHOOK_SECRET` ([Paying people in their bank](../disputes-and-refunds/paying-people.md)). Two mode switches, `STRIPE_MODE` (Premier) and `PAYMENTS_STRIPE_MODE` (money on places' connected accounts), so one cannot take the other live; anything but exactly `live` is test, and live without `STRIPE_ALLOW_LIVE=true` is refused. Only Pato flips them. | Pato | per payment |
| Resend (email) | the owner's credit-line decision email; the one sender is `_shared/integrations/email/email.ts` | EF secrets `EMAIL_API_KEY`, `EMAIL_FROM`; while either is unset nothing is sent and each decision logs a skip | Pato: dashboard | per email past the free tier |
| Expo (EAS) · Sentry · Apple Developer · Google Play | build, ship and watch the phone app; Expo also delivers push notifications | the bundle's public `EXPO_PUBLIC_*` config; the App Store Connect key is stored in Expo | Pato · agents: Expo MCP | plans and yearly fees |
| Linear (workspace canzeco) | the ledger of issues | Actions secret `LINEAR_API_KEY`; EF secrets `LINEAR_API_KEY`, `LINEAR_TEAM_ID`, `LINEAR_ASSIGNEE_ID` (`cron-adds-alarm` files an issue; without the key it files nothing) | Pato · agents: Linear MCP | yes |
| Notion | Core: business and vision. Rules and Docs live in the repo. | no token anywhere | Pato · agents: Notion MCP | yes |
| Instagram · Facebook | links only: a guest types a handle, enrichment scrapes | none; no Instagram API credential exists | — | no |
| DNS and registrar for mesita.ai | unrecorded | none in the repo | Pato | yearly |
| Agent platforms | Anthropic Claude (Claude Code is the only coding agent), OpenAI ChatGPT | each its own account, outside the product | Pato | yes, outside product cost |

## Twilio numbers

`supabase/integrations/twilio/numbers.json` is the inventory: what each number is for, who configures its webhooks, and whether it may be released. Releasing a number cannot be undone, and none is marked releasable.

- **+1 628 278 4122**, Mesita Verifications: the Messaging Service that texts sign-in codes. If it dies, nobody signs in.
- **+1 628 296 0710**, Mesita Reservations: a1 dials places from it and a3 answers it (Mesita calls no guest). Its webhooks belong to ElevenLabs; never point a Twilio webhook at it.
- The rest (a legacy guest line, a notifications number and a company virtual phone) are listed in the file.

## Rotation

No rotation has been recorded and there is no schedule. To rotate: set the new value in the one place named above, then redeploy if it is Vercel env (Edge Function secrets need no deploy). Log the date and the name, never the value, in a `decision:` comment on an operations issue.

## Cost

Nothing tracks spend. The Bills column is the list to track; amounts never go on this page.
