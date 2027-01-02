# Consumers

A consumer is a guest: a person who uses the Mesita phone app to find restaurants, reserve, buy credits and pay. Every guest is one account, made the first time they sign in ([Sign-in](../sign-in/README.md)), and every guest is treated the same: there are no tiers, classes or invitation codes. What a guest has is a small set of facts: a member number, a name, a sex, a year of birth, a photo, a language, an optional phone and Instagram handle and a privacy level. There is no paid plan: every guest may make the same number of reservations a month ([The monthly cap](../reservations/reservation-cap.md)). The one that was built, [Mesita One](../future/mesita-one.md), was removed.

The account lives in two tables. `consumers` holds one row per guest, keyed by the Auth user id. `consumer_instagram` holds the Instagram half, one row only for a guest who saved a handle. Both are written only by Edge Functions (RLS on, no client policy), and one module, `supabase/supabase/functions/_shared/consumers/consumer-doc.ts`, is the single writer of both. The phone app never touches the database: it reads the account through `consumer-profile-get` and changes it through `consumer-profile-update` and `consumer-instagram-claim`. The app side lives in `apps/mobile/shared/src/features/identity/` (the model, the photo upload, onboarding and Me › Profile) and `apps/mobile/shared/src/features/settings/` (Me and the pages it opens).

The guest sees and edits their account on **Me**, the phone app's last tab. Operators cannot edit a guest: Admin › Consumers only lists them. Closing an account is the guest's own act, and it keeps money and reservation history while clearing the person.

## Topics

- [The account](the-account.md)
- [Instagram on the account](instagram.md)
- [Me](me.md)
- [Me › Profile](profile.md)
- [Data map and privacy](data-map-and-privacy.md)
- [Closing an account](closing-an-account.md)
