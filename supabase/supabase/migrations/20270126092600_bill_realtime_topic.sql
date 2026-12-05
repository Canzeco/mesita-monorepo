-- MESITA-5740 — a bill tells both screens the moment it changes: one
-- Realtime topic per bill, published by the database.
--
-- The guest's Pay Bill screen and the waiter's page poll today. This gives
-- each bill a topic they can listen on instead; the screens subscribe in
-- MESITA-5780 (guest) and MESITA-5812 (waiter). The database pings, the
-- screens re-read through the doors they already use (consumer-pay-code-get,
-- service-bill-get).
--
--   · pay_bills.channel_key: 32 hex characters (128 random bits), set when
--     the row is created; rows that exist get their own by the default. It is
--     not the bill id and not the scan token. Only the two live doors answer
--     it, as the topic `bill:<channel_key>`, and only to the two people in
--     the checkout, each through a door that already checks them.
--   · A public Broadcast topic, not a private channel: the waiter's page has
--     no Supabase session and could not join one. The key is unguessable and
--     the payload is { "version": <n> } and nothing else (realtime.send adds
--     the message's own random `id` when the payload has none): never an
--     amount, a name or an id of ours. Hearing it says only "re-read now".
--   · Event "change", the name every topic carries (_shared/core/realtime.ts).
--   · One event per bill per transaction, carrying the bill as it stands at
--     commit. The pay_bill_* functions write a row two or three times in one
--     call (a requote, then the status, then the payment), so the triggers
--     are DEFERRED constraint triggers: they fire at commit, read the row as
--     the transaction leaves it, and the first one for a bill sends; the
--     rest see the same row and stay quiet (a transaction-local note).
--   · Watched: insert, and an update that changes any column the two screens
--     read (status, version, amounts, quote, the handshake taps, the payment
--     steps, who ended it and why). The seen stamps the polls write are not
--     watched: they are not a change either screen shows.
--   · Behind the feature flag `bill_realtime` (app_config.feature_flags, the
--     reader rule of _shared/core/flags.ts: on only for the boolean true).
--     Off, nothing is written to realtime.messages.
--   · Never fails the bill write: realtime.send turns its own failure into a
--     warning, and the trigger catches anything else.
--
-- Additive and idempotent: one column (added if missing, with a default),
-- three functions (create or replace), two triggers (dropped and created).
-- No policy, no grant to a client role: pay_bills stays RLS-on with no
-- policy.

-- ━━━ The key ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.pay_bills
  add column if not exists channel_key text not null
    default encode(extensions.gen_random_bytes(16), 'hex');

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.pay_bills'::regclass
       and conname = 'pay_bills_channel_key_check'
  ) then
    alter table public.pay_bills
      add constraint pay_bills_channel_key_check check (channel_key ~ '^[0-9a-f]{32}$');
  end if;
end
$$;

comment on column public.pay_bills.channel_key is
  'MESITA-5740: 128 random bits (hex) naming the bill''s public Realtime topic bill:<channel_key>. Answered only by consumer-pay-code-get and service-bill-get for a live bill with the flag bill_realtime on; never by a list or a Monitor read.';

-- ━━━ The flag ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.bill_realtime_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(
    (select (c.feature_flags -> 'bill_realtime') = 'true'::jsonb
       from public.app_config c
      where c.id = 1),
    false);
$function$;

comment on function internal.bill_realtime_on() is
  'MESITA-5740: the feature flag bill_realtime as the database reads it, the rule of _shared/core/flags.ts (on only for the boolean true; a missing row or key is off).';

revoke all on function internal.bill_realtime_on() from public, anon, authenticated;

-- ━━━ The one send ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Its own function so a test can make the send fail and see the bill write
-- stand.
create or replace function internal.realtime_bill_send(p_channel_key text, p_version integer)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  perform realtime.send(
    jsonb_build_object('version', p_version),
    'change',
    'bill:' || p_channel_key,
    false);
end
$function$;

comment on function internal.realtime_bill_send(text, integer) is
  'MESITA-5740: { version } on the public Realtime topic bill:<channel_key>, event "change". Called only by pay_bills_announce.';

revoke all on function internal.realtime_bill_send(text, integer) from public, anon, authenticated;

-- ━━━ The trigger ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.pay_bills_announce()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_key text;
  v_version integer;
  v_sig text;
  v_told text;
begin
  begin
    if not internal.bill_realtime_on() then
      return null;
    end if;

    -- The row as the transaction leaves it (this fires at commit).
    select b.channel_key, b.version,
           b.id::text || ':' || md5(row(b.status, b.version, b.bill_cents, b.tip_cents, b.quote,
                                        b.received_version, b.took_cents, b.tender, b.charging_at,
                                        b.paid_at, b.needs_review_at, b.ending_at, b.end_reason,
                                        b.ended_by, b.left_by, b.not_mine, b.cancel_reason)::text)
      into v_key, v_version, v_sig
      from public.pay_bills b
     where b.id = new.id;
    if v_key is null then
      return null;
    end if;

    -- Told already in this transaction, about this same row: quiet.
    v_told := coalesce(current_setting('mesita.bills_told', true), '');
    if position(v_sig in v_told) > 0 then
      return null;
    end if;
    perform set_config('mesita.bills_told', v_told || v_sig || ',', true);

    perform internal.realtime_bill_send(v_key, v_version);
  exception when others then
    raise warning '[realtime] bill % not announced: %', new.id, sqlerrm;
  end;
  return null;
end
$function$;

comment on function internal.pay_bills_announce() is
  'MESITA-5740: at commit, tells the bill''s public topic bill:<channel_key> { version } once per transaction, only with the flag bill_realtime on. Never fails the write.';

revoke all on function internal.pay_bills_announce() from public, anon, authenticated;

drop trigger if exists pay_bills_realtime_insert on public.pay_bills;
create constraint trigger pay_bills_realtime_insert
  after insert on public.pay_bills
  deferrable initially deferred
  for each row
  execute function internal.pay_bills_announce();

drop trigger if exists pay_bills_realtime_update on public.pay_bills;
create constraint trigger pay_bills_realtime_update
  after update of status, version, bill_cents, tip_cents, quote, received_version, took_cents, tender,
                  charging_at, paid_at, needs_review_at, ending_at, end_reason, ended_by, left_by,
                  not_mine, cancel_reason
  on public.pay_bills
  deferrable initially deferred
  for each row
  when ((old.status, old.version, old.bill_cents, old.tip_cents, old.quote, old.received_version,
         old.took_cents, old.tender, old.charging_at, old.paid_at, old.needs_review_at, old.ending_at,
         old.end_reason, old.ended_by, old.left_by, old.not_mine, old.cancel_reason)
        is distinct from
        (new.status, new.version, new.bill_cents, new.tip_cents, new.quote, new.received_version,
         new.took_cents, new.tender, new.charging_at, new.paid_at, new.needs_review_at, new.ending_at,
         new.end_reason, new.ended_by, new.left_by, new.not_mine, new.cancel_reason))
  execute function internal.pay_bills_announce();
