# Security headers

Every web app (landing, business, admin, service) sends the same five security headers on every path, set in its own `next.config.ts` `headers()` on `/:path*`: an enforced Content-Security-Policy, X-Frame-Options, X-Content-Type-Options, Referrer-Policy and Strict-Transport-Security. The policy lists each app's real outside origins, so a new outside origin is a line in that app's policy or the browser blocks it.

## The five headers

- **Content-Security-Policy**, enforced. Shared by every app: `default-src 'self'`; images from `'self'`, `data:`, `blob:` and any HTTPS host; fonts from `'self'` and `data:`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`. `frame-ancestors` is `'none'` on admin and business and `'self'` on landing and service.
- **X-Frame-Options** matches `frame-ancestors`: `DENY` on admin and business, `SAMEORIGIN` on landing and service. No app frames another.
- **X-Content-Type-Options**: `nosniff`.
- **Referrer-Policy**: `strict-origin-when-cross-origin`.
- **Strict-Transport-Security**: `max-age=63072000` (two years), with no `includeSubDomains` (not every `mesita.ai` subdomain is confirmed HTTPS-only, and a two-year pin is slow to undo) and no preload.

## The origins each app adds

- **Landing** (mesita.ai) connects to the Supabase project's origin and to `maps.googleapis.com`. Scripts come from `maps.googleapis.com` and `maps.gstatic.com` (the Maps JavaScript API on Home's pin step and Search), styles from `fonts.googleapis.com`, fonts from `fonts.gstatic.com`; the map's tiles are images, already allowed. `worker-src 'self' blob:` serves pdf.js and the map's workers. `frame-src` allows `drive.google.com` and `docs.google.com` (a place's Drive or Docs menu) and `maps.google.com` and `www.google.com` (the map embed on a place's Overview).
- **Business** connects to Supabase (`*.supabase.co` over https and wss) and frames the Google Maps embed (`maps.google.com`, `www.google.com`) on Profile and the place profile preview.
- **Admin** connects to Supabase, frames `*.google.com`, and loads the Maps JavaScript API on Manage multiple's map with Google's published CSP list: scripts from `*.googleapis.com`, `*.gstatic.com`, `*.google.com`, `*.ggpht.com`, `*.googleusercontent.com` and `blob:`; styles from `fonts.googleapis.com`; fonts from `fonts.gstatic.com`; connections to `*.googleapis.com`, `*.google.com`, `*.gstatic.com`, `data:` and `blob:`; `worker-src 'self' blob:`.
- **Service** (the waiter's page) connects to Supabase, including the websocket its bill topic uses, and frames nothing (`frame-src 'none'`).

## Extra headers on the landing

Some landing addresses carry a key or belong to one person, so they get more:

- `/g/…` (a gift link, whose address carries its key): `Referrer-Policy: no-referrer`, `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.
- The old guest addresses the web answers for the app (`/pay`, `/wallet`, `/me`, `/reserve`, `/reservation`, `/reservations`, `/saved`, `/sign`, and everything under them): `Referrer-Policy: no-referrer`, since `/pay/join/<token>` can carry a key.
- `/r/…` (a Referrals link) and `/app/return` (the return from a hosted flow): `noindex, nofollow`.

## Why scripts and styles keep `'unsafe-inline'`

Next.js inlines its bootstrap and page data as inline scripts. The only stricter option is a per-request nonce set by the proxy, which makes every page render dynamically, and a page that stays static loses every script under a nonce policy. The policy still limits script files to the listed origins.

## No reporting

There is no report-only header and no reporting endpoint. A violation shows only in the visitor's browser console, so after a change that adds an origin, check the console on the live page.
