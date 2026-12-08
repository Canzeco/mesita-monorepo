-- MESITA-6309: the daily add limit is retired. Pato, 2026-12-07: a guest
-- pays to add (MESITA-6299), an owner adds from Business (MESITA-6308), and
-- the free add needs no daily cap either. No Edge Function takes the key any
-- more, and limit_take allows a key with no row, so deleting it is safe while
-- older function copies still run. Admin › Limits stops listing it with the
-- same merge (LIMITS in _shared/core/limits.ts).

delete from public.app_limit_takes where key = 'places_added_per_account_day';
delete from public.app_limit_hits where key = 'places_added_per_account_day';
delete from public.app_limits where key = 'places_added_per_account_day';
