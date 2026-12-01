-- MESITA-5303 — Home and Pay rows read the place's credit room, batched.
--
-- withVouchersUpTo (_shared/payments.ts) builds vouchers_on_sale for a page
-- of list rows (Home, Pay, the catalog) without ever checking the place's
-- Credits Limit room (MESITA-3947/4732): a place whose Offers page
-- (_shared/vouchers.ts readCreditRoom + vouchersOnSale) would already read
-- "Sold out" still showed Prepay available on the list rows. Reading
-- place_credit_limit + wallet_place_outstanding per row would be two RPCs
-- for up to 50 rows at once (ID_CHUNK) — too many. This is the one batched
-- read, shaped like admin_credit_limits: it takes every id on the page and
-- answers all of them in one round trip, reusing place_credit_limit_info
-- (the tiered limit) and wallet_place_outstanding (the outstanding credit)
-- row by row inside a single query, exactly as admin_credit_limits already
-- does for its own page.
--
-- place_credit_room_batch(place_ids, livemode): one row per id, { place_id,
-- currency, outstanding_cents, limit_cents }. currency travels with the row
-- so the caller never needs a second lookup to price a voucher in it.
-- limit_cents is null exactly when place_credit_limit_info's is (no own
-- limit and no default for the currency): the caller reads that as "no
-- room at all", same as the single-place path (overCreditLimit, fail
-- closed).

create or replace function public.place_credit_room_batch(p_place_ids uuid[], p_livemode boolean)
 returns table (place_id uuid, currency text, outstanding_cents bigint, limit_cents bigint)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select p.id,
         lower(p.currency),
         public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint,
         (public.place_credit_limit_info(p.id, p_livemode) ->> 'limit_cents')::bigint
    from public.places p
   where p.id = any(coalesce(p_place_ids, '{}'::uuid[]));
$function$;
revoke all on function public.place_credit_room_batch(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.place_credit_room_batch(uuid[], boolean) to service_role;
comment on function public.place_credit_room_batch(uuid[], boolean) is
  'MESITA-5303: every given place''s Credits Limit room in one call, one row per id, { place_id, currency, outstanding_cents, limit_cents } — place_credit_limit_info''s tiered limit_cents and wallet_place_outstanding''s outstanding_cents, read row by row inside one query (admin_credit_limits''s own shape), never once per place from the caller. limit_cents null = no room at all (fail closed, as overCreditLimit). Read by withVouchersUpTo (_shared/payments.ts) for a whole list page; the single-place Offers read (_shared/vouchers.ts readCreditRoom) keeps its own two RPCs. Service role only.';
