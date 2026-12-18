# The guarantor

A guarantor is one person who answers, with the restaurant's company, for what it owes Mesita. They sign the same Commerce agreement the owner signed, from their own link, with their own Mesita account. **No place is asked for one today:** the Commerce agreement text in force does not require it, and everything below is built and off. **The draft contract goes another way:** one verified person signs and owes the debt, through Docusign, with no second signature (Pato, 2026-12-17, MESITA-7241; [the drafts](../credits/README.md), one per country). What is below stays as built until that contract is approved and built.

## The text decides

The requirement travels with the text. Each row of `credit_account_terms` has `requires_guarantor`, false for every row so far. A place whose owner signed a text with it false behaves as if guarantors did not exist. Under a text with it true, one guarantor signs beside the owner.

## What waits for the signature

While the guarantor has not signed, the database refuses, whoever asks:

- the US$10,000 line the owner's signature brings: the signature is saved and the line waits; once the guarantor has signed, the owner presses **Read and accept** again and it opens;
- approving a request or granting a line (Admin), and accepting an approved one (the owner): `needs_guarantor`, 409;
- any line going live (trigger `place_credit_lines_need_guarantor`);
- selling new credit, if the place already had live lines: vouchers and bids pause, as they do for a new owner ([A new owner](sign-the-commerce-agreement.md#a-new-owner)). Credit guests already hold works.

## The owner's side

Commerce, on the web and in Mesita Business on the phone, shows one more step while the live text requires it: **Your guarantor signs**, after Connect Stripe. Once the place is onboarded, the same thing is a row of the Accounts box.

| State | What it shows |
| --- | --- |
| Not asked | Who a guarantor is, and **Share link** |
| Waiting | "Waiting for their signature", when the link was made, and **New link** |
| Signed | Their legal name and the date |

Only the owner makes the link (`business-guarantor-link-create`); an editor and Mesita staff cannot. The owner sends it themselves: Mesita messages nobody. The link is shown once, when it is made. **New link** makes another and the old one stops at once. It has no other expiry.

The owner may be their own guarantor: they then sign twice, once for the company and once as a person.

## The guarantor's side

The link is `mesita.ai/guarantor/<key>`, 43 characters. It is a secret: the database keeps only its SHA-256.

1. **On the web** they read who asks, for which place, what signing means and the whole text. Nothing is signed there. One button gets the app; "Have the app? Open it there" opens the same link in it.
2. **In the Mesita app** (`/me/guarantor`) they sign in with their phone's code, read the same page, type their full legal name and, if they want, an email, and press **Agree and sign**.

The phone must be proved by a code. An account that came in with Google or Apple and has no verified phone is sent to add one (`needs_phone`). After signing, the link keeps opening their copy of the text, with the date, and never says who signed.

`consumer-guarantor-link-get` reads the link and `consumer-guarantor-sign` signs. A dead or replaced link is `gone`, 404. Another person on a used link gets `already_signed`. A text that changed since the page was read is `terms_changed`: they read the new one first. A repeat by the same person answers the same signature.

## What is kept

`commerce_guarantors`, one row per owner's signature (`contract_id`), holds the guarantor's Mesita account, legal name, verified phone, email if given, the version and SHA-256 of the text, the time, the IP address and the device. Nothing signed can be changed or deleted. Only Edge Functions read it. **No ID number and no ID photo is asked for or stored**.

Staff see all of it in a line's Details on Admin › Activations ([Staff decide a request](staff-decision.md)). `internal.commerce_guarantors_evidence` is the same list. The [case file](collection.md#the-case-file) of an ended account carries the signature that stood when it ended.

## When it is needed again

The signature belongs to one owner's signature, in one Commerce account, under one text. So a guarantor signs again when:

- **the place opens another Commerce account;**
- **a new owner signs.** They bring their own guarantor; the former one's signature stays as record;
- **a new text is signed** and requires one.

If a guarantor closes their Mesita account, the signature stays, like the owner's. Nothing lets a guarantor withdraw.

## Publishing the text

One reviewed migration inserts the approved text in `credit_account_terms` with `requires_guarantor` true. Nothing else changes. From then on:

- a place signed at the older text keeps selling on its live lines;
- once its owner signs the new text, the guarantor is required, and **its sales pause until they sign**. Tell owners first.

## Paying the debt

When the account ends owing money, the guarantor gets a notice in the app and can pay the whole debt there, at `/me/guarantor` ([The guarantor's page](collection.md#the-guarantors-page)). Only the person who signed for that account sees it.
