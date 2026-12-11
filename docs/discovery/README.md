# Discovery

**How a guest finds a place.** Discovery is **four Sources, four Pipelines (Name · Map · Catalog · Deep), three Signals, two Gates and one Factor (Premier)**. The model is code: `_shared/discovery/discovery-surface.ts`, with an admin twin that `discovery-surface.contract.test.ts` pins equal and `discovery-surface.test.ts` checks against the call sites. Name runs twice, for the guest's Search bar and for the Admin & Business search (admin Single Place › Find and Business › Places, one searchbar with the same caps; stored keys `name` and `name.admin`). Surface law: [Rules](../../rules/README.md) §2, detailed on [Apps](../README.md). The catalog: [Atlas](../atlas/README.md) + [Create · Enrich · Edit](../enrichment/README.md).

## Topics

- [The model](the-model.md)
- [Signals and the Premier factor](signals.md)
- [Lanes and feeds](lanes-and-feeds.md)
- [The score](the-score.md)
- [The Home feed (the Catalog pipeline)](home-feed.md)
- [Admin Discovery](admin-discovery.md)
- [Known limits](known-limits.md)
- [Retired](retired.md)
