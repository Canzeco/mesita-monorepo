# [partners.mesita.ai](http://partners.mesita.ai) moved to Me › Partners

> **Since MESITA-6289 (2026-12-07)** the web guest app and its proxy are deleted: nothing in the repo answers [partners.mesita.ai](http://partners.mesita.ai) any more. The lines below are history. MESITA-6289 had moved the domain onto the Vercel project `mesita-web-landing`, and it was removed from there on 2026-12-08 (MESITA-6281); its DNS record at Porkbun is left for Pato to delete.

There is no partner console: the program lives at `/me/partners` in the consumer app (Me › Partners above, now Me › Referrals in the phone app; detail in Docs › Referrals).

- **The host rule (gone).** The proxy (`src/lib/supabase/middleware.ts`, `partnersHostRoute`) answered 308 to `https://mesita.ai/me/partners` for every address on [partners.mesita.ai](http://partners.mesita.ai) except `/auth`, `/api`, `/og` and `/apple-icon`, which were served as they were. On [mesita.ai](http://mesita.ai), `/partners` and everything under it answered 308 to `/me/partners`.
- **Set up outside the repo (gone)**: the domain [partners.mesita.ai](http://partners.mesita.ai) sat on the Vercel project `mesita-web-consumer`, only to answer the 308s; MESITA-6289 moved it onto `mesita-web-landing` when that project was deleted, and it was removed from `mesita-web-landing` on 2026-12-08 (MESITA-6281). The DNS record at Porkbun is left for Pato.
