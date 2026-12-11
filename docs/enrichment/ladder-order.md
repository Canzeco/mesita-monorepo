# The order is load-bearing

- **Serp before Links**: the Resolver cannot choose between five Instagram candidates from a name and a city.
- **Links before Social**: you cannot scrape the Instagram until you know which one.
- **Social before Images**: Images collects posts from the profile Social attached.
- **Description at 7, Vectors at 8**: Vectors embeds what Description wrote.

Reordering costs correctness, not latency: the Resolver picks the wrong account and every later step enriches a different business. Reviews is the one step with slack — nothing downstream needs it but synthesis — so it runs beside Social, both being Apify gathers.
