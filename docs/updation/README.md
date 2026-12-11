# Updation

Updation keeps a place current after it exists, and lets staff switch a place on, off or out. A place's facts drift: Google changes its hours, it gains reviews, its Instagram gains followers. Mesita refreshes them at three levels, cheapest first: **Fast Update** re-reads Google's listing (hours, phone, address, rating, links Google lists); **Deep Update** re-scrapes the reviews and the social numbers (the 100 newest Google reviews, Instagram and Facebook followers, Foursquare popularity, Visiting hours); **Deep Enrich** re-runs the whole research ladder, which is [Enrichment](../enrichment/README.md)'s.

All three run on one trigger: **views**. Each different signed-in guest who opens a place's profile adds one to its view count, and each level runs at "first after N views, then every M views". N = 0 runs the level right after the place is created. Fast Update and Deep Update each have an On switch. An admin can also run every level by hand, on one place or many. The schedules and switches are set on Admin › Configurations › **Updation**.

Beside the refreshes sit the **Edit** writes on places already on Mesita: **Enable** and **Disable** (list or unlist a place for guests) and **Delete** (archive it). Bulk writes run from Admin › Multiple Places, whose boxes confirm paid and destructive runs and never resend a paid write blind. How a place gets into Mesita in the first place is [Creation](../creation/README.md).

## Topics

- [Fast Update](fast-update.md)
- [Deep Update](deep-update.md)
- [Google review history and Foursquare popularity](review-history-and-popularity.md)
- [View levels](view-levels.md)
- [The Updation page](updation-page.md)
- [Edit: enable, disable, delete and the write boxes](edit.md)
