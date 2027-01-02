# On the place profile

A place's profile carries likes in two spots: the **Like** tile, where the guest likes or unlikes the place, and two totals in the Stats card. Nothing on it says who liked or opened the place, and there is no "I went" button. The screen is `apps/mobile/shared/src/features/place/screens/place-screen.tsx`.

## The Like tile

- The profile's white band ends in five black tiles: **Like** · Maps · Contact · Share · More. More shows whoever runs the place, and opens a menu: Claim this business, Upgrade ([The Upgrade page](../premier/upgrade-page.md)) and Report.
- **Like** writes a `saved` event ([The two events](the-two-events.md)). Once liked the tile reads **Liked** with a red heart.
- **Tapping Liked** asks for confirmation, then removes the like and confirms it in a toast.
- **Signed out,** the tile asks the visitor to sign in first and finishes the like after.
- Below the band, the pinned Mesita row (a Credits row when the guest holds credit here, then Reserve over Buy Bonus, Prepay on the web) and the tab strip stay on screen as the page scrolls. Those belong to [Reservations](../reservations/README.md), [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

## The totals

The tabs are **Overview · Reviews · Menu**. Overview's Stats card shows **Mesita Views** and **Mesita Likes**, the place's own counts, which name nobody ([The two events](the-two-events.md#counts-a-place-shows)).
