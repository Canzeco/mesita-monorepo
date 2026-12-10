# On the place profile

No line above the actions: the Like tile alone says the guest liked the place (MESITA-4868, Pato 2026-11-24: "remove the you liked this … with the like is nough"). Who viewed and liked it is in the place's **Social** tab (Overview · Reviews · Social · Menu; [The feed](the-feed.md) has the tab). There is no social block inside Reviews and no I went (MESITA-2567).

The actions are one row of tiles, **Like** (Liked, a red heart, once liked) · Maps · Contact · Share · Upgrade (when the place can be upgraded), then the pinned Mesita row: a Credits row when the guest holds credit at the place, then Reserve · Buy Credits · Bid Credits, solid red, green and blue (`features/place/screens/place-screen.tsx`, `offer-row.tsx`, MESITA-6566; Bid Credits opens `/pay/bid`). A Like writes a `saved` event and unliking deletes it ([The two events](the-two-events.md)).
