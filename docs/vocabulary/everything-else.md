# Everything else

Words that belong to no single system.

- **review** — an external rating and review from Google and other sites, shown on the place screen's **Reviews** tab. Mesita has no reviews of its own, and no review is ever rewarded.
- **event** — a happening a place hosts, bounded in time (a DJ night, a live set, a tasting). Not an entity and not built ([Events](../events/README.md)); Mesita Social Search waits on it. Engineering logs named `*_events` (beacons, receipts, `funnel_events`) are never this word in guest copy.
- **Sign** — nothing today. The phone once showed a visitor a Sign tab; since it lost its guest mode (MESITA-6842) a signed-out phone is the sign-in page alone. No tab, pay step or bill state is called Sign. [Sign-in](../sign-in/README.md).
- **Soon** — the tag or page a surface wears when it is designed and not live.
- **feature flag** — a key of `app_config.feature_flags`, declared in `FLAGS` (`_shared/core/flags.ts`) and read on the server by `flagOn`; off unless the stored value is `true`. A client never decides: a function hands it the answer.
- **visit, in code comments** — ordinary English for a browser session ("for this visit") is fine in a code comment, never in copy.
