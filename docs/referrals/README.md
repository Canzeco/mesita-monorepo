# Referrals

Referrals is how Mesita pays people to bring places in. A **referrer** is any guest who takes one code from Mesita and shares it. When a place is created or makes its **first Premier purchase** with that code, the payer gets **20% off** (Create US$16 instead of US$20, Create + Premier US$160 instead of US$200) and the referrer earns **50% of what was actually charged**, on the create and on Premier alike (US$8, US$80); an owner may use their own code (Pato, 2026-12-14, MESITA-6902; [The deal](deal.md)). The program is built for influencers, but nothing in it is specific to them: a promoter, a waiter or an agency joins the same way. The whole program sits behind the feature flag `genesis_partners`, which is **on in production** (migration `20270131120000_partners_on.sql`). Off, every partner function answers 404 `not_available`, the checkouts show no code field, and Me › Referrals shows "Opening soon".

The flow has four steps. A guest opens Me › Referrals in the phone app, generates a code and connects a light Stripe account that can only receive money. They share the code or its link, `https://mesita.ai/r/<CODE>`. The payer types it in a checkout, where the server checks it at once and prices the discount. When the purchase settles, Mesita records a commission and transfers it to the referrer's Stripe account. A refund or a dispute takes the commission back. A second way to pay people, straight to their bank account with no Stripe account of their own, is built and off ([Paying people in their bank](../disputes-and-refunds/paying-people.md)); no commission uses it yet. The discount and the commission are two constants, `PARTNER_DISCOUNT_PERCENT` and `PARTNER_COMMISSION_PERCENT`, in `supabase/supabase/functions/_shared/partners/code.ts`. The words that name the two numbers are literals in the locales: `mePartners` in the phone app, `guest.referral` and `guest.referralsPage.steps` on mesita.ai, whose Referrals page also works out its amounts from twins in `apps/web-landing/src/lib/platform-prices.ts`. Changing either number means editing those too.

**Two names.** People read **Referrals**, because "Partners" sounds like business co-owners in Mexico. Everything people never see says **partner**: the tables `partners`, `partner_codes`, `partner_commissions` and `place_partner_codes`; every Edge Function (`consumer-partner-*`, `business-partner-code-check`, `admin-partner*`, `cron-partner-transfers-sync`); the shared code in `_shared/partners/`; the flag; the answer codes (`not_partner`, `partner_codes_off`, `partner_deactivated`); the i18n keys (`mePartners`, `upgrade.partnerCode`); and the routes (`/me/partners` in the phone app, `/partners` in Admin). In these Docs, "partner" inside a code name means the referrer.

What the referral link does with the app and without it, beside every other shared link, is [Links](../links/README.md#a-referral).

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
