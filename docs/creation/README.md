# Creation

Creation is how a place enters Mesita. A place starts as a Google listing: someone (an admin, a guest, a business owner, or an anonymous visitor on mesita.ai) picks it by its Google Place ID, and **Create** turns it into a Mesita place in one synchronous call. Create checks that the listing is alive and allowed, saves Google's facts, writes a first short description with one AI prompt, and makes the place searchable. It returns as soon as the place exists. The new place is shown to guests at once, but it is **not Enriched**: the deep research run is [Enrichment](../enrichment/README.md), and keeping it fresh later is [Updation](../updation/README.md).

Every door calls the same function, `createMinimalPlace` in `supabase/supabase/functions/_shared/places/create-place.ts`. The doors differ only in who may call them, which switches gate them, and whether the add is paid. A guest who adds a place that is not yet on Mesita pays a small price while charging is on; opening a place Mesita already holds is always free. Each add leaves raw steps in a funnel table that Admin › Payments counts.

Key words: **Create** (the function and the admin button), **Add a place** (the guest's words for the same call, on the phone and mesita.ai alike since MESITA-6890; MESITA-6752 had made it Create a place), **door** (an Edge Function that calls Create), **create on open** (a guest or admin opening a Google-only result's full profile, which creates it), **ladder** (the nine steps 0–8 that Create and Enrich share; Create runs 0 · 1 · 7 · 8).

## Topics

- [Create](create.md)
- [The doors](doors.md)
- [The paid add](paid-add.md)
- [The add funnel](add-funnel.md)
- [The Creation page](creation-page.md)
