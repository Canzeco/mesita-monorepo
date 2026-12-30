# Social

**Social shows where Mesita members go: who liked a place and who looked at it.** It is activity, not reviews. There are no comments, no ratings, no in-app reviews and no follow graph: nobody follows anybody, and every member who can see Social sees every member who is shown. Its job is social proof. A guest deciding where to eat sees that real people nearby are opening and liking a place right now.

The mental model is two events and one privacy rule. A member makes an event by tapping the heart on a place (**liked**, stored as kind `saved`) or by opening a place's profile (**viewed**). The server stores both and reads them back in three ways: the **feed** (Home's Social chip, everyone's events near the guest, newest first), a place's own **Social tab** (that place's events), and the **person card** (one member's whole history, opened from a feed row). A fourth read is the **likes preview** on Home's place cards: the three newest likers' faces and "Ana and 7,012 others like this". Who appears anywhere is decided once, on the server, by the member's **privacy level**: a Private member's likes show as "A private user", with nothing else of them, and they see nobody; Public adults appear, and a Public adult with a saved Instagram handle also shows their photo and @handle. Minors are always Private. A guest can **block** or **report** the member behind any event.

Clients never touch the data. Every read and write goes through an Edge Function (`consumer-activity-track`, `consumer-activity-list`, `consumer-person-get`, `consumer-person-block`, `consumer-person-report`, `consumer-saved-places-list`, and `consumer-catalog-list` for the likes preview), and no member id ever leaves the server: the apps name a person by the event they tapped. The phone app (`apps/mobile`) is the full Social surface. The guest web at mesita.ai shows a place's Social tab read-only, as a signed-out visitor sees it, and has no feed of its own ([Social on the guest web](guest-web.md)).

## Topics

- [The two events](the-two-events.md)
- [Privacy levels](privacy-levels.md)
- [Instagram, for Social](instagram-for-social.md)
- [The feed](the-feed.md)
- [On the place profile](on-the-place-profile.md)
- [The person card](person-card.md)
- [Block and report](block-and-report.md)
- [The likes preview on place cards](likes-preview-on-home.md)
- [Social on the guest web](guest-web.md)
- [Where the data lives](where-the-data-lives.md)
- [The functions](the-functions.md)
