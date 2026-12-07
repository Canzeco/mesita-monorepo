# Partners

A partner is a guest account that shares one code. It is Mesita's way to bring places in: the program aims at influencers, and is called Partners so promoters, waiters and agencies fit too. A payer who types the code when paying Mesita gets 10% off and no more; the partner earns 30% of what the payer actually paid, after the discount. Both numbers live in one place in code, `supabase/supabase/functions/_shared/partners/code.ts` (`PARTNER_DISCOUNT_PERCENT`, `PARTNER_COMMISSION_PERCENT`), and nowhere else. Everything below is behind the `genesis_partners` flag (Admin › feature flags).

## Topics

- [The deal](deal.md)
- [The code](code.md)
- [The instant check](instant-check.md)
- [The discount at payment](discount-at-payment.md)
- [The commission](commission.md)
- [Taking a commission back](taking-a-commission-back.md)
- [Connecting Stripe](connecting-stripe.md)
- [The partner's code and money](partner-code-and-money.md)
- [Me › Partners](me-partners.md)
- [What Admin sees](what-admin-sees.md)
- [Open questions](open-questions.md)
