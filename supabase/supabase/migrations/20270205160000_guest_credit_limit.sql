-- MESITA-7247: how much credit one guest may hold at one place.
--
-- Pato, 2026-12-17: "max should be 5 big vouchers. no more. even if gifts,
-- you cannot claim gifts if that exceds your limit", then "or you know what,
-- 10 big vouchers".
--
--   · guest_credit_limit: the credit of 10 Big vouchers with their bonus, at
--     today's price (Admin › Pricing): MX$24,000, US$1,200.
--   · guest_credit_room: what the guest holds at the place's open Commerce
--     account and that limit. Held = the guest's ledger there (ready and
--     pending), the gifts they sent that nobody took (they can take them
--     back), and purchases still being paid (the window
--     commerce_account_outstanding counts).
--   · wallet_open_purchase (vouchers and bids) and wallet_claim_gift refuse
--     with `guest_cap` what would pass it. Both read it under the place's
--     money lock, so a buy and a claim at once cannot both pass.
--
-- Credit that comes BACK to its owner is never refused: a gift taken back
-- was already counted, and a refunded bill returns what the guest had.

create or replace function public.guest_credit_limit(p_currency text)
 returns bigint
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select 10 * (b.price + floor(b.price * b.bonus_bps / 10000))::bigint
    from (select (c.voucher_prices_cents -> lower(p_currency) ->> 'voucher_5000')::numeric as price,
                 c.big_bonus_bps::numeric as bonus_bps
            from public.cashback_defaults c
           limit 1) b;
$function$;
revoke all on function public.guest_credit_limit(text) from public, anon, authenticated;
grant execute on function public.guest_credit_limit(text) to service_role;
comment on function public.guest_credit_limit(text) is
  'MESITA-7247: the most credit one guest may hold at one place, in hundredths of p_currency: 10 Big vouchers with their bonus at today''s price. Null for a currency with no voucher prices.';

create or replace function public.guest_credit_room(p_consumer_id uuid, p_place_id uuid, p_currency text, p_livemode boolean)
 returns table(held_cents bigint, limit_cents bigint)
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with a as (select internal.commerce_account_open_id(p_place_id) as id)
  select (coalesce((select sum(e.amount_cents) from public.wallet_entries e
                     where e.consumer_id = p_consumer_id and e.commerce_account_id = a.id
                       and e.currency = lower(p_currency) and e.livemode = p_livemode), 0)
          + coalesce((select sum(g.amount_cents) from public.wallet_gifts g
                     where g.sender_id = p_consumer_id and g.commerce_account_id = a.id
                       and g.currency = lower(p_currency) and g.livemode = p_livemode and g.status = 'open'), 0)
          + coalesce((select sum(p.amount_cents + coalesce(p.bonus_cents, 0)) from public.wallet_purchases p
                     where p.consumer_id = p_consumer_id and p.commerce_account_id = a.id
                       and p.currency = lower(p_currency) and p.livemode = p_livemode
                       and p.status in ('opening', 'open')
                       and p.created_at > now() - make_interval(mins => coalesce(p.pay_window_minutes, 10) + 20)), 0))::bigint,
         public.guest_credit_limit(p_currency)
    from a;
$function$;
revoke all on function public.guest_credit_room(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.guest_credit_room(uuid, uuid, text, boolean) to service_role;
comment on function public.guest_credit_room(uuid, uuid, text, boolean) is
  'MESITA-7247: the credit a guest holds at a place (ledger, gifts sent and not taken, purchases still being paid) and the most they may hold (guest_credit_limit).';

do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.wallet_open_purchase(jsonb, jsonb, bigint)'::regprocedure,
       E'    return jsonb_build_object(''ok'', false, ''code'', ''place_cap'');\n  end if;\n',
       E'    return jsonb_build_object(''ok'', false, ''code'', ''place_cap'');\n  end if;\n'
       || E'  -- MESITA-7247: and the guest''s own limit here, under the same lock.\n'
       || E'  declare\n    g record;\n  begin\n'
       || E'    select * into g from public.guest_credit_room(v_consumer, v_place, p_lead ->> ''currency'', v_livemode);\n'
       || E'    if g.limit_cents is null or g.held_cents + v_credit > g.limit_cents then\n'
       || E'      return jsonb_build_object(''ok'', false, ''code'', ''guest_cap'', ''held_cents'', g.held_cents, ''limit_cents'', g.limit_cents);\n'
       || E'    end if;\n  end;\n'),
      ('public.wallet_claim_gift(text, uuid, boolean)'::regprocedure,
       E'  perform public.wallet_lock(p_recipient_id, v.place_id);\n',
       E'  perform public.wallet_lock(p_recipient_id, v.place_id);\n'
       || E'  -- MESITA-7247: a gift past the guest''s limit here stays open. Read under\n'
       || E'  -- the place''s money lock, the one a buy takes, so both cannot pass.\n'
       || E'  perform pg_advisory_xact_lock(hashtextextended(''wallet_purchase_cap:'' || v.place_id::text, 0));\n'
       || E'  declare\n    g record;\n  begin\n'
       || E'    select * into g from public.guest_credit_room(p_recipient_id, v.place_id, v.currency, v.livemode);\n'
       || E'    if g.limit_cents is null or g.held_cents + v.amount_cents > g.limit_cents then\n'
       || E'      return jsonb_build_object(''ok'', false, ''code'', ''guest_cap'', ''held_cents'', g.held_cents, ''limit_cents'', g.limit_cents,\n'
       || E'        ''currency'', v.currency);\n'
       || E'    end if;\n  end;\n'),
      ('public.wallet_bid_accept_open(uuid, uuid, text)'::regprocedure,
       E'case when v_open ->> ''code'' = ''place_cap'' then ''place_cap'' else ''in_progress'' end',
       E'case when v_open ->> ''code'' in (''place_cap'', ''guest_cap'') then v_open ->> ''code'' else ''in_progress'' end')
    ) as t (fn, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.fn);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7247: % no longer reads the known way', r.fn;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;
