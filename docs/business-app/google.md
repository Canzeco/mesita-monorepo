# Prepaid › Google

Prepaid's second sub-page, beside Vouchers (Pato, 2026-12-28, MESITA-8112), puts a place's vouchers on its Google profile. Its address is `/places/<id>/payments/google` (MESITA-7684). Google has no voucher or ticket listing for a restaurant, so the one allowed route is an **Offer** the place posts on its own Google Business Profile, with a link to its page on mesita.ai, where the voucher is bought. Today the owner posts it by hand and this page hands over every word. Mesita posting it for the owner is a later issue (below).

## What the page shows

One column (`payments/GooglePanel.tsx`), drawn by `CommercePage.tsx` like Vouchers and Account. No capacity bar sits over it.

| State | The page |
|---|---|
| The place is not onboarded | Both of Prepaid's chips, Vouchers and Google, wear a padlock and the page is the "Activate Payments first" panel with a button to Account |
| The account ended | The ended-account card, as at every Payments address |
| No voucher is On | "Turn a voucher on in Vouchers to show it on Google." and **Go to Vouchers**, which opens Vouchers. Nothing to post |
| A voucher is On | The preview, the kit and the count, below |

1. **How it looks on Google**: the Offer's title, its dates, its details and Google's link label, with a language picker, Español or English, that starts on the console's language. It changes the preview and the kit together, so an owner who works in English can post in Spanish.
2. **Post it yourself**: three steps (open the place on Google, a link built from the place's Google id; choose Add update, then Offer; copy each line), then one row per field of Google's Offer form, in Google's order: Offer title, Start date (today), End date (90 days on, in the place's time zone), Offer details, Link to redeem offer. Each row has **Copy**, which reads Copied for two seconds and is announced to a screen reader. If the browser refuses the clipboard, the text is left selected. The field names were written from Google's Offer form as of 2026-12-22; check them against the live form when it changes.
3. **Opens from Google, last 30 days**: the number, with "Times your Mesita page was opened from this offer's link." At zero it says "No opens from Google yet."; when the count cannot be read it says so and never shows 0.

Vouchers shows one quiet link under its table, **Show these on Google**, while a voucher is On.

## The Offer's words

One function writes them, `offerText` in `supabase/.../_shared/business/google-offer.ts`, from the vouchers switched On and the catalog's prices in the place's currency. The page never composes them. `business-payments-get` returns them as `google`: `texts` in English and Spanish (null when no voucher is On), `link`, `google_place_id`, `days` and `opens_30d`.

- **Title**: the largest bonus percent on sale, "20% extra when you prepay" ("10%" when Medium is the largest On, "5%" when only Small is). The details name every voucher that is On, the largest first. Google holds a title to 58 characters; a test checks every currency and language.
- **Details**: what the guest pays and gets for each voucher that is On, the larger first, then "Buy it on Mesita in a minute. The credit never expires." The last sentence is there because the Offer itself ends after 90 days and the credit does not. A voucher that is Off is never named (tested).
- **Link**: `https://mesita.ai/place/<id>?utm_source=google`. The guest web redirects it to the place's slug with the query kept.

No photo is offered yet: the owner picks one in Google's form.

## How an open is counted

The guest web's place screen sends `source: "google"` with its view when the address carries `utm_source=google` (`apps/web-landing/.../place/track.ts`). `consumer-activity-track` keeps only that one word and writes it to `place_events.source` on the row's insert, so a reopen inside 30 minutes, which is no new row, never changes it. The column accepts null or `google` (a check constraint); a new source is a new migration. The count is those rows for the place in the last 30 days.

It is a count Mesita cannot verify: the address is public and anyone can open it or call the function. It is capped like every signed-out view (per address and place an hour). Only the guest web sends a source, so an open in the phone app is never counted here.

## The phone

The phone's list of Payments views carries `google` so a link to the page is known there; it opens Payments. The page itself is a later issue.

## Later: Mesita posts it

Planned and approved (Pato, 2026-12-22), not built, its own issue: the owner connects the place's Google Business Profile once and Mesita keeps one Offer posted, reposts it before it ends and removes it when vouchers stop selling, behind a flag `google_offers`. It waits on two things only Pato can do: a Google Cloud project with Business Profile API access approved by Google, and one real Offer created, read and deleted on a test profile, since nobody has confirmed that Google lets a third party post offers that sell prepaid credit.
