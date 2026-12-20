-- MESITA-7485: drop premier_subscriptions, the last of the one-day Business
-- subscription (MESITA-7478, removed by MESITA-7484). Premier is only ever a
-- one-time purchase (Pato, 2026-12-19). The table never held a row in
-- production (0 read 2026-12-19) and no function reads it since #7252.
-- The block refuses to drop a table that holds one: that would be money.
-- Rollback: 20270207140000_premier_subscriptions.sql holds the definition.

do $$
begin
  if exists (select 1 from public.premier_subscriptions) then
    raise exception 'premier_subscriptions holds rows; a paid subscription must be ended in Stripe first';
  end if;
end
$$;

-- contract-drop-ok: #7252
drop table public.premier_subscriptions;
