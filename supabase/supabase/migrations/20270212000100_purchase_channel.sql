-- MESITA-8078: a voucher purchase says where it was started.
--
-- wallet_purchases.channel is null for the phone app, which is every row so
-- far, and 'web' for a purchase started on the one-place web app,
-- rewards.mesita.ai (docs/vouchers/buy-on-the-web.md). Lead and followers
-- alike. It is not `origin`, which says the buy came from the Pay Bill offer.
-- A web purchase runs express pay's two steps with a typed card, so its
-- pay_source is 'express' and its pay_with stays null; channel is what tells
-- it from a wallet purchase. consumer-voucher-buy reads it to keep a web
-- purchase and a phone one from finishing each other, and to ask the bank
-- for 3-D Secure on every web charge.
--
-- wallet_open_purchase is patched in place (pg_get_functiondef + replace, as
-- 20270211180200 did, so nothing that landed since its last full text is
-- undone): the lead's `channel` is written on the lead and on every follower.
-- A lead with no channel writes null, so every caller that sends none (the
-- phone, bids) is unchanged.
--
-- Additive: one nullable column, one check. Nothing is switched on here.
--
-- Rollback: reverse the four replaces below; then
--   alter table public.wallet_purchases drop column channel;

alter table public.wallet_purchases
  add column if not exists channel text;

alter table public.wallet_purchases
  drop constraint if exists wallet_purchases_channel_check;
alter table public.wallet_purchases
  add constraint wallet_purchases_channel_check check (channel is null or channel in ('web'));

comment on column public.wallet_purchases.channel is
  'MESITA-8078: where the purchase was started: null = the phone app, web = rewards.mesita.ai (a typed card the browser confirms; pay_source express, pay_with null). Lead and followers alike. Written by wallet_open_purchase from the lead.';

do $patch$
declare
  r record;
  v_def text := pg_get_functiondef('public.wallet_open_purchase(jsonb, jsonb, bigint)'::regprocedure);
begin
  for r in
    select * from (values
      ('request_id, pay_source, pay_with, origin, pay_window_minutes,',
       'request_id, pay_source, pay_with, origin, channel, pay_window_minutes,'),
      ('p_lead ->> ''origin'', v_window,',
       'p_lead ->> ''origin'', p_lead ->> ''channel'', v_window,'),
      ('basket_lead_id, pay_source, pay_with, origin, pay_window_minutes)',
       'basket_lead_id, pay_source, pay_with, origin, channel, pay_window_minutes)'),
      ('r ->> ''pay_with'', p_lead ->> ''origin'', v_window);',
       'r ->> ''pay_with'', p_lead ->> ''origin'', p_lead ->> ''channel'', v_window);')
    ) as t (v_old, v_new)
  loop
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-8078: wallet_open_purchase no longer reads the known way: %', r.v_old;
    end if;
    v_def := replace(v_def, r.v_old, r.v_new);
  end loop;
  execute v_def;
end
$patch$;
