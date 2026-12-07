# C2. Security headers (every web app)

Each web app (admin, business, consumer, landing, visit) sends six headers on every path, set in its own `next.config.ts` `headers()` on `/:path*` (MESITA-5970):

- **Content-Security-Policy**, enforced, holds only `frame-ancestors`: `'none'` on admin and business, `'self'` on consumer, landing and visit. **X-Frame-Options** matches: DENY or SAMEORIGIN. No app frames another.
- **X-Content-Type-Options** nosniff; **Referrer-Policy** strict-origin-when-cross-origin; **Strict-Transport-Security** `max-age=63072000` (no includeSubDomains, no preload).
- **Content-Security-Policy-Report-Only** lists each app's real origins. Supabase (`*.supabase.co` over https and wss) is on every app except landing, which allows only `'self'`. Admin and business add the Google Maps embed frames (`maps.google.com`, `www.google.com`). Consumer adds Stripe (Stripe.js from `js.stripe.com` for adding a card and paying ahead, its frames on `js.stripe.com` and `hooks.stripe.com`, `api.stripe.com`; Checkout is a redirect), menus from any HTTPS host (Drive preview frames, pdf.js fetches), `worker-src 'self' blob:`, and images from any HTTPS host. No policy sets a reporting endpoint, so violations show only in the visitor's browser console. Enforcing this policy, and narrowing consumer's `https:` wildcards first, is MESITA-6059.
