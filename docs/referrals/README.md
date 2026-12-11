# Referrals

Referrals is how Mesita pays people to bring places in. A **referrer** is any guest who takes one code from Mesita and shares it. When a place makes its **first Premier purchase** with that code, the payer gets **10% off** (US$108 instead of US$120) and the referrer earns **50% of what was actually paid**, after the discount (US$54); adding a place earns nothing, and an owner may use their own code (Pato, 2026-12-11, MESITA-6698; [The deal](deal.md)). The program is built for influencers, but nothing in it is specific to them: a promoter, a waiter or an agency joins the same way. The whole program sits behind the feature flag `genesis_partners`, which is **off in production** (`app_config.feature_flags` holds no `genesis_partners` key, and a missing key reads off). While it is off, every partner function answers 404 `not_available`, the checkouts show no code field, and Me › Referrals shows "Opening soon".

The flow has four steps. A guest opens Me › Referrals in the phone app, generates a code and connects a light Stripe account that can only receive money. They share the code or its link, `https://mesita.ai/r/<CODE>`. The payer types it in a checkout, where the server checks it at once and prices the discount. When the purchase settles, Mesita records a commission and transfers it to the referrer's Stripe account. A refund or a dispute takes the commission back. The discount and the commission are two constants, `PARTNER_DISCOUNT_PERCENT` and `PARTNER_COMMISSION_PERCENT`, in `supabase/supabase/functions/_shared/partners/code.ts`. The phone's explainer and Me's Referrals card write the same numbers as literals (`partners-explain.tsx` computes its example with `* 0.9` and `* 0.5`, and "50%" appears there and in `me-screen.tsx`), so changing either number also means editing those two screens.

**Two names.** People read **Referrals**, because "Partners" sounds like business co-owners in Mexico. Everything people never see says **partner**: the tables `partners`, `partner_codes`, `partner_commissions` and `place_partner_codes`; every Edge Function (`consumer-partner-*`, `business-partner-code-check`, `admin-partner*`, `cron-partner-transfers-sync`); the shared code in `_shared/partners/`; the flag; the answer codes (`not_partner`, `partner_codes_off`, `partner_deactivated`); the i18n keys (`mePartners`, `upgrade.partnerCode`); and the routes (`/me/partners` in the phone app, `/partners` in Admin). In these Docs, "partner" inside a code name means the referrer.

## Topics

- [The deal](deal.md)
- [The code](code.md)
- [The instant check](instant-check.md)
- [The discount at payment](discount-at-payment.md)
- [The saved code](saved-code.md)
- [The commission](commission.md)
- [Taking a commission back](taking-a-commission-back.md)
- [Connecting Stripe](connecting-stripe.md)
- [Making a code and reading earnings](partner-code-and-money.md)
- [Me › Referrals](me-referrals.md)
- [What Admin sees](what-admin-sees.md)
- [Open questions](open-questions.md)
