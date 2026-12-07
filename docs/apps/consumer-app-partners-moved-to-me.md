# [partners.mesita.ai](http://partners.mesita.ai) moved to Me › Partners

There is no partner console: the program lives at `/me/partners` in the consumer app (Me › Partners above; detail in Docs › Partners).

- **The host rule.** The proxy (`src/lib/supabase/middleware.ts`, `partnersHostRoute`) answers 308 to `https://mesita.ai/me/partners` for every address on [partners.mesita.ai](http://partners.mesita.ai) except `/auth`, `/api`, `/og` and `/apple-icon`, which are served as they are. On [mesita.ai](http://mesita.ai), `/partners` and everything under it answers 308 to `/me/partners`.
- **Set up outside the repo**: the domain [partners.mesita.ai](http://partners.mesita.ai) stays on the Vercel project `mesita-web-consumer`, only to answer the 308s, until MESITA-6281 removes it.
