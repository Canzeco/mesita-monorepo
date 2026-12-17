# Referrals

**Referrals is not in the MVP** (Pato, 2026-12-17, MESITA-7215): it is run by hand, and the product does not offer it. The flag `genesis_partners` is **off in production** (migration `20270205120000_partners_off.sql`), and `REFERRALS_OPEN` is false in the phone app and on mesita.ai (`lib/referrals-open.ts` in each): Me has no Referrals card and `/me/partners` goes to Me; mesita.ai has no Referrals menu item, no pill on Add, and `/referrals` and `/r/<CODE>` go on to Add. The code and the tables stay; Admin's two Referrals pages left the console (MESITA-7269, [What Admin sees](what-admin-sees.md)). No code and no commission existed when it closed. **To bring it back:** a migration that turns the flag on, both constants true, and Admin pages for the referrers and their payouts. The whole story and why it waits are in [Future › Referrals](../../future/referrals.md). Everything below is how it works when it is open.

Referrals is how Mesita pays people to bring places in. A **referrer** is any guest who takes one code from Mesita and shares it. When a place is created or makes its **first Premier purchase** with that code, the payer gets **20% off** (the place US$16 instead of US$20, Premier US$160 instead of US$200) and the referrer earns **50% of what was actually charged**, on the create and on Premier alike (US$8, US$80); a referrer may pay with their own code and gets the 20% off, but earns nothing on it (Pato, 2026-12-14, MESITA-6987; [The deal](deal.md)). The program is built for influencers, but nothing in it is specific to them: a promoter, a waiter or an agency joins the same way. The whole program sits behind the feature flag `genesis_partners`, which is off today (above). Off, every partner function answers 404 `not_available`, the checkouts show no code field, and Me › Referrals would show "Opening soon".

The flow has four steps. A guest opens Me › Referrals in the phone app and makes a code; that needs no bank account and no Stripe. They share the code or its link, `https://mesita.ai/r/<CODE>`. The payer types it in a checkout, where the server checks it at once and prices the discount. When the purchase settles, Mesita records a commission. Staff pay it to the referrer's own bank account, in a payout ([Paying people in their bank](../disputes-and-refunds/paying-people.md)); a refund or a dispute takes it back. **Bank payouts are closed today** (`global_payouts` is off until Stripe approves Mesita): referrers earn, their commissions are kept for them, and they are paid once bank payouts open, with no promised date. The discount and the commission are two constants, `PARTNER_DISCOUNT_PERCENT` and `PARTNER_COMMISSION_PERCENT`, in `supabase/supabase/functions/_shared/partners/code.ts`. The words that name the two numbers are literals in the locales: `mePartners` in the phone app, `guest.referral` and `guest.referralsPage.steps` on mesita.ai, whose Referrals page also works out its amounts from twins in `apps/web-landing/src/lib/platform-prices.ts`. Changing either number means editing those too.

**Two names.** People read **Referrals**, because "Partners" sounds like business co-owners in Mexico. Everything people never see says **partner**: the tables `partners`, `partner_codes`, `partner_commissions` and `place_partner_codes`; every Edge Function (`consumer-partner-*`, `business-partner-code-check`, `admin-partner*`, `cron-partner-transfers-sync`); the shared code in `_shared/partners/`; the flag; the answer codes (`not_partner`, `partner_codes_off`, `partner_deactivated`); the i18n keys (`mePartners`, `upgrade.partnerCode`); and the route `/me/partners` in the phone app. In these Docs, "partner" inside a code name means the referrer.

What the referral link does with the app and without it, beside every other shared link, is [Links](../links/README.md#a-referral).

## Topics

- [The deal](deal.md)
- [The code](code.md)
- [The instant check](instant-check.md)
- [The discount at payment](discount-at-payment.md)
- [The saved code](saved-code.md)
- [The commission](commission.md)
- [Taking a commission back](taking-a-commission-back.md)
- [The bank account](bank-account.md)
- [Making a code and reading earnings](partner-code-and-money.md)
- [Me › Referrals](me-referrals.md)
- [What Admin sees](what-admin-sees.md)
- [Open questions](open-questions.md)
