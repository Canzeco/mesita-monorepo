# On the place profile

A place's profile carries Social in two spots: the **Like** tile, where the guest likes or unlikes the place, and the **Social** tab, which lists who viewed and liked this place. Nothing above the actions says who liked it, there is no social block inside Reviews, and there is no "I went" button. The screen is `apps/mobile/shared/src/features/place/screens/place-screen.tsx`.

## The Like tile

- The profile's white band ends in five black tiles: **Like** · Maps · Contact · Share · Upgrade. Upgrade always shows, whoever owns the place and whatever its plan ([The Upgrade page](../premier/upgrade-page.md)). The top bar's dots menu has Upgrade too, and Claim this business.
- **Like** writes a `saved` event ([The two events](the-two-events.md)). Once liked the tile reads **Liked** with a red heart.
- **Tapping Liked** asks for confirmation, then removes the like and confirms it in a toast.
- **Signed out,** the tile asks the visitor to sign in first and finishes the like after.
- Below the band, the pinned Mesita row (a Credits row when the guest holds credit here, then Reserve · Buy Credits, and Bid Credits once bids are on) and the tab strip stay on screen as the page scrolls. Those belong to [Reservations](../reservations/README.md), [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

## The Social tab

The tabs are **Overview · Reviews · Social · Menu**. Social (`features/place/screens/social.tsx`) reads `consumer-activity-list` with the place's id:

- **This place's events only**, newest first, with no 15 km circle and no Latest events cap. Who is named, and how a row looks, follow [the feed](the-feed.md)'s rules: same faces, same sentence, same privacy and block filters.
- **Live, without moving.** While the tab is on screen, each like of this place announced on `feed:all` raises "N new posts" as the first row; a tap reads the list again from the newest page. The tab never polls.
- **A Private viewer** sees the same notice as on the feed instead of rows.
- **Paging** works like the feed: a sealed cursor and a button for the next page.

The Overview tab's Stats card shows Mesita Views and Mesita Likes, the place's own counts ([The two events](the-two-events.md#counts-a-place-shows)).
