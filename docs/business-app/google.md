# Google

Google is a row of Mesita Business's side menu, after Partner (Pato, 2026-12-30, MESITA-8162). Its page says one thing, the same at every place, whatever its account or its vouchers: **Coming soon**, "Your vouchers and a Reserve button, on your Google profile." (Spanish: **Próximamente**, "Tus vouchers y un botón de Reservar, en tu perfil de Google.") There is no button and nothing to set up. The row wears a quiet **Soon** pill.

- **Address.** `/places/<id>/payments/google`, where it has been since MESITA-7684, so old links open it. It is a page of its own (`payments/google/page.tsx`, the tab `google` in `lib/routes.ts`), not one of Partner's: only the Google row lights, there is no bar and no padlock, and it shows with the Payments capability off (`PAGE_CAPABILITY.google` is null).
- **What left.** Until MESITA-8162 the page was a kit: every word of an **Offer** for the owner to post by hand on the place's Google Business Profile, with a preview, a Copy button per line and a count of opens; Prepaid Vouchers had a **Show these on Google** link to it. Both are gone. An Offer an owner already posted keeps working, since its link is the place's page on mesita.ai.
- **What stays, on the server.** The Offer's words and the count of opens, below, for the day Mesita posts them itself.

## The Offer's words

One function writes them, `offerText` in `supabase/.../_shared/business/google-offer.ts`, from the vouchers switched On and the catalog's prices in the place's currency. No page draws them today. `business-payments-get` returns them as `google`: `texts` in English and Spanish (null when no voucher is On), `link`, `google_place_id`, `days` and `opens_30d`.

- **Title**: the largest bonus percent on sale, "20% extra when you prepay" ("10%" when Medium is the largest On, "5%" when only Small is). The details name every voucher that is On, the largest first. Google holds a title to 58 characters; a test checks every currency and language.
- **Details**: what the guest pays and gets for each voucher that is On, the larger first, then "Buy it on Mesita in a minute. The credit never expires." The last sentence is there because the Offer itself ends after 90 days and the credit does not. A voucher that is Off is never named (tested).
- **Link**: `https://mesita.ai/place/<id>?utm_source=google`. The guest web redirects it to the place's slug with the query kept.

## How an open is counted

The guest web's place screen sends `source: "google"` with its view when the address carries `utm_source=google` (`apps/web-landing/.../place/track.ts`). `consumer-activity-track` keeps only that one word and writes it to `place_events.source` on the row's insert, so a reopen inside 30 minutes, which is no new row, never changes it. The column accepts null or `google` (a check constraint); a new source is a new migration. The count is those rows for the place in the last 30 days.

It is a count Mesita cannot verify: the address is public and anyone can open it or call the function. It is capped like every signed-out view (per address and place an hour). Only the guest web sends a source, so an open in the phone app is never counted here.

## The phone

The phone's list of Payments views carries `google`, so a link to the page is known there; it opens Payments. The phone app is paused and has no Google page.

## Later

- **Vouchers on Google.** Planned and approved (Pato, 2026-12-22), not built, its own issue: the owner connects the place's Google Business Profile once and Mesita keeps one Offer posted, reposts it before it ends and removes it when vouchers stop selling, behind a flag `google_offers`. It waits on two things only Pato can do: a Google Cloud project with Business Profile API access approved by Google, and one real Offer created, read and deleted on a test profile, since nobody has confirmed that Google lets a third party post offers that sell prepaid credit.
- **A Reserve button.** An idea, with its open questions in [Google Business Profile](../future/google-business-profile.md).
