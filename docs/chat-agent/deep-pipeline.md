# The Deep pipeline

Deep is Discovery's meaning search: it answers a request in the guest's own words ("an intimate jazz bar for a second date") by finding the places whose own summary is closest in meaning. It embeds the request once, asks Postgres for the nearest place vectors, and re-scores them with the **Description** signal. Its only caller is the Chat Agent ([A turn, step by step](a-turn.md)). Code: `runDeepPipeline` and `deepDepsFor` in `_shared/discovery/deep-pipeline.ts`, and the SQL function `public.deep_knn`.

## What it compares

- **The place side** is precomputed. Each ready place has one embedding (`place_enrichment.embedding`) of its **Semantic Summary** (`embedding_source_text`: name, category, About, zone and city, address, price level; no tags). Enrichment writes it ([Enrichment](../enrichment/README.md)). The About alone is never embedded, and no name is embedded for search.
- **The request side** is the guest's text, embedded once per Deep run with the embeddings model set on Admin › Models (`models_config.embeddings.model`, read by `resolveEmbeddingModel`). No other pipeline pays for an embedding.
- **The signal** is Description: cosine(request vector, place vector), clamped to 0..1 (`descriptionSimilarity`; [Discovery › Signals](../discovery/signals.md#description)).

## Step by step

1. **Read the text.** Trim it and cut it at 2,000 characters (`DEEP_QUERY_MAX`). Under 3 characters (`DEEP_MIN_QUERY`) is not a description of anything: Deep returns nothing and embeds nothing.
2. **Embed it** with OpenAI (`embedSingle`). No key, or a failed call: Deep returns nothing.
3. **Find the nearest places in Postgres** (`deep_knn(p_query, p_limit, p_min_similarity, p_require_active)`). It reads every place that is `active`, `ready`, has an embedding of the same dimensions as the query, and, while the Active check is on, is `OPERATIONAL`. It orders them by cosine distance, then name, then id, applies the similarity floor, and returns the nearest `p_limit` (at most 100). There is no pool cap: the sort runs over every gated place, so no matching place is dropped by a pre-cut.
4. **Over-fetch for families.** When the guest asked for kinds of place, Deep asks `deep_knn` for 4 × its limit (`DEEP_FAMILY_OVERFETCH`), because the nearest vectors are taken before the Family gate.
5. **Gate and re-score.** Drop places outside the requested families (`familyGate`), recompute the cosine in TypeScript (the scoring contract), drop anything under the floor or with no name, sort best first, ties on name then id, and keep the limit.
6. **Return** each place's id, slug, name, address, families, Google stars and review count, its About cut to 280 characters (the evidence Chat may quote), and its similarity rounded to three decimals.

## Its settings

Two numbers in `discovery_config.deep`, edited on Admin › Configurations › Memo ([Configurations](../admins/configurations.md)):

- `deep.limit`, **Places per search**: how many places Deep returns, and also the cap on the Chat Agent's whole merged list.
- `deep.minSimilarity`, **Lowest match**: a floor on the Description score; 0 keeps every place with a vector.

## What Deep is not

- It has no gates of its own besides the Active check and the optional Family gate; no radius, no Google floor, no Premier factor.
- It does not read Mesita Social: events have no engine, so the second declared source returns nothing.
- It does not search the web; no web source exists in the model.
- A place with no summary vector cannot be judged and is left out, not ranked as a mismatch. A place whose profile is not ready is never a candidate.
