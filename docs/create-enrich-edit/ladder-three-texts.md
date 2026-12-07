# The three texts

Each has one reader and none is collapsed into another: the **identity note** (step 2, read by the Resolver; pipeline context, never stored, never the source of a URL) · the **SERP Summary** (step 2, read by the Presentation; pipeline context, never stored) · the **Presentation** (step 7, `description`; what a guest reads) · the **Semantic Summary** (step 7 writes, step 8 embeds; `embedding_source_text`, what the index reads). Embedding the Presentation would bloat the vector with narrative; showing the Summary would shrink the profile to a stub.
