-- MESITA-8251 (Pato, 2027-01-02, on the search data enrichment wrote and
-- nothing reads: "RENIVE THEM"). Step two of two, after MESITA-8248.
--
-- The functions live since MESITA-8248 neither read nor write these, and no
-- view, policy or SQL function names them:
--
--   1. place_enrichment.embedding, each place's search vector, with its index.
--   2. place_enrichment.embedding_source_text, the summary it was made from.
--   3. The `embedding` step in each stored enrichment map. The ladder has
--      seven steps, so a stored count of 8 becomes 7.
--
-- Unchanged: place_enrichment_events keeps its old rows, as history.
--
-- Rollback: a new migration. The data is not kept: it can only be made again
-- from the profiles, with OpenAI.

begin;

set local lock_timeout = '5s';

drop index public.place_enrichment_embedding_hnsw;

alter table public.place_enrichment
  drop column embedding,
  drop column embedding_source_text;

update public.place_enrichment
   set enrichment = case
         when (enrichment ->> 'highWater')::int > 7
           then jsonb_set(enrichment #- '{functions,embedding}', '{highWater}', '7'::jsonb)
         else enrichment #- '{functions,embedding}'
       end
 where enrichment #> '{functions,embedding}' is not null
    or (enrichment ->> 'highWater')::int > 7;

commit;
