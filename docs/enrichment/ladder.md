# A. The ladder — nine steps, two flows

One sequence: `0 Seed · 1 Details · 2 Serp · 3 Links · 4 Social · 5 Reviews · 6 Images · 7 Description · 8 Vectors`. **Create runs 0 · 1 · 7 · 8**, awaiting each in one function. **Enrich runs 1–8** in one Render task that writes once. `details` is step 1 and `embedding` is step 8 for both callers. Seed is Create-only and never stamped: the row existing is the seed. Steps 2–6 are Enrich-only. Every reader matches on a step **key**, never a number.
