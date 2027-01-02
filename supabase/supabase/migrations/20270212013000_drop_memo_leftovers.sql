-- MESITA-8248 (Pato, 2027-01-02, on Memo's old settings and limits and the
-- search data nothing reads: "RENIVE THEM"). Step one of two.
--
-- Memo, the AI chat, left in MESITA-8237 and its stored settings stayed. No
-- function on main reads any of these, and the search model's key falls back
-- to the same model in the code until the functions of this merge are live:
--
--   1. app_config.memo_config, its greeting (with its CHECK).
--   2. app_config.models_config `memo` and `embeddings`.
--   3. app_config.discovery_config `chat` and `deep`. `name.deep`, the Search
--      bar's own numbers, stays.
--   4. The three ask_turns_* limits, with what they counted.
--   5. deep_knn, the nearest-places function with no caller.
--
-- Step two drops place_enrichment's search vector and its text, once the
-- functions deployed with this merge have stopped writing them.
--
-- Unchanged: `memo` as a source of past card views (place_impressions).
--
-- Rollback: a new migration. The function is in 20261203080000, the limits in
-- 20270126095300 and 20270204160100.

begin;

set local lock_timeout = '5s';

drop function public.deep_knn(text, integer, double precision, boolean);

update public.app_config
   set models_config = models_config - 'memo' - 'embeddings',
       discovery_config = discovery_config - 'chat' - 'deep'
 where models_config ?| array['memo', 'embeddings']
    or discovery_config ?| array['chat', 'deep'];

alter table public.app_config
  alter column models_config set default '{"v": 1, "enricher": {"model": "gpt-4o-mini"}}'::jsonb,
  drop column memo_config;

delete from public.app_limit_takes where key in ('ask_turns_per_member_day', 'ask_turns_per_visitor_day', 'ask_turns_visitors_day');
delete from public.app_limit_hits where key in ('ask_turns_per_member_day', 'ask_turns_per_visitor_day', 'ask_turns_visitors_day');
delete from public.app_limits where key = 'ask_turns_per_member_day';
delete from public.app_limits where key = 'ask_turns_per_visitor_day';
delete from public.app_limits where key = 'ask_turns_visitors_day';

commit;
