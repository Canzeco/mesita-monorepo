# Referrals

Referrals is Mesita's way to bring places in. A referrer is a consumer who shares one code; the program aims at influencers, and its name says what anyone does in it, so promoters, waiters and agencies fit too. A payer who types the code when paying Mesita gets 10% off and no more; the referrer earns 50% of what the payer actually paid, after the discount. Both numbers live in one place in code, `supabase/supabase/functions/_shared/partners/code.ts` (`PARTNER_DISCOUNT_PERCENT`, `PARTNER_COMMISSION_PERCENT`) for the server; the phone's explainer and Me's Referrals card still write them as literals (`partners-explain.tsx`'s `* 0.9` and `* 0.5`, and "50%" there and in `me-screen.tsx`), so a change to either number owes those edits too. Everything below is behind the `genesis_partners` flag, off in production; it is switched by a migration on `app_config.feature_flags` (read by `_shared/core/flags.ts`; the Admin Flags page left, MESITA-6253).

**The two names.** Users read **Referrals** (Pato, 2026-12-07, MESITA-6296; "Partners" read as business co-owners in Mexico). Everything they never see keeps the old word: the tables `partners`, `partner_codes` and `partner_commissions`, every Edge Function (`consumer-partner-*`, `business-partner-code-check`, `admin-partner*`, `cron-partner-transfers-sync`), `_shared/partners/`, the flag `genesis_partners`, the answer codes (`not_partner`, `partner_codes_off`, `partner_deactivated`), the i18n keys (`mePartners`, `upgrade.partnerCode`) and the routes (`/me/partners` in the phone app, `/partners` in Admin). In these Docs, "partner" in a code name means the referrer.

## Topics

- [The deal](deal.md)
- [The code](code.md)
- [The instant check](instant-check.md)
- [The discount at payment](discount-at-payment.md)
- [The saved code](saved-code.md)
- [The commission](commission.md)
- [Taking a commission back](taking-a-commission-back.md)
- [Connecting Stripe](connecting-stripe.md)
- [The referrer's code and money](partner-code-and-money.md)
- [Me › Referrals](me-referrals.md)
- [What Admin sees](what-admin-sees.md)
- [Open questions](open-questions.md)
