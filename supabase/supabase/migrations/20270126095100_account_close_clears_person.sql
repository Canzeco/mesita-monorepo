-- MESITA-6169: closing a guest account clears the whole person.
--
-- 1. History tables stop cascading away. reservations, pay_bills,
--    consumer_bill_closures and wallet_loyalty_cards pointed at consumers (and
--    the last three at places) ON DELETE CASCADE, against the deletion law
--    (delete-history-free.ts: a guest or place with history is never
--    hard-deleted). They are RESTRICT now, so a delete that would take money
--    or bookings with it fails instead.
-- 2. consumers.full_name stays in step with first_name + last_name by a
--    trigger, not by every writer. The column stays (readers select it); no
--    writer sets it any more.
-- 3. consumer_write(): one transaction for the consumers half and the
--    consumer_instagram half of a consumer write (they were two calls).
-- 4. consumer_auth_identities_delete(): unlinks a closed account's Google /
--    Apple sign-in so the same provider account signs up as a new user.
--
-- Additive and idempotent: constraints are dropped and re-added under the same
-- names, functions are create or replace, the trigger is dropped first. No row
-- changes. Every history row already points at an existing consumer or place,
-- so the re-added constraints validate.
--
-- Rollback: re-add the five constraints with ON DELETE CASCADE; drop trigger
-- consumers_full_name_sync and function internal.consumers_full_name_sync();
-- drop functions public.consumer_write and public.consumer_auth_identities_delete.

-- ─── 1. history does not cascade ─────────────────────────────────────

alter table public.reservations drop constraint if exists reservations_consumer_id_fkey;
alter table public.reservations
  add constraint reservations_consumer_id_fkey
  foreign key (consumer_id) references public.consumers(id) on delete restrict;

alter table public.pay_bills drop constraint if exists pay_bills_consumer_id_fkey;
alter table public.pay_bills
  add constraint pay_bills_consumer_id_fkey
  foreign key (consumer_id) references public.consumers(id) on delete restrict;
alter table public.pay_bills drop constraint if exists pay_bills_place_id_fkey;
alter table public.pay_bills
  add constraint pay_bills_place_id_fkey
  foreign key (place_id) references public.places(id) on delete restrict;

alter table public.consumer_bill_closures drop constraint if exists consumer_bill_closures_consumer_id_fkey;
alter table public.consumer_bill_closures
  add constraint consumer_bill_closures_consumer_id_fkey
  foreign key (consumer_id) references public.consumers(id) on delete restrict;
alter table public.consumer_bill_closures drop constraint if exists consumer_bill_closures_place_id_fkey;
alter table public.consumer_bill_closures
  add constraint consumer_bill_closures_place_id_fkey
  foreign key (place_id) references public.places(id) on delete restrict;

alter table public.wallet_loyalty_cards drop constraint if exists wallet_loyalty_cards_consumer_id_fkey;
alter table public.wallet_loyalty_cards
  add constraint wallet_loyalty_cards_consumer_id_fkey
  foreign key (consumer_id) references public.consumers(id) on delete restrict;
alter table public.wallet_loyalty_cards drop constraint if exists wallet_loyalty_cards_place_id_fkey;
alter table public.wallet_loyalty_cards
  add constraint wallet_loyalty_cards_place_id_fkey
  foreign key (place_id) references public.places(id) on delete restrict;

-- ─── 2. full_name is derived ─────────────────────────────────────────

create or replace function internal.consumers_full_name_sync()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  new.full_name := nullif(pg_catalog.btrim(
    coalesce(new.first_name, '') || ' ' || coalesce(new.last_name, '')
  ), '');
  return new;
end;
$function$;
revoke all on function internal.consumers_full_name_sync() from public, anon, authenticated;

drop trigger if exists consumers_full_name_sync on public.consumers;
create trigger consumers_full_name_sync
  before insert or update of first_name, last_name, full_name on public.consumers
  for each row execute function internal.consumers_full_name_sync();

-- Rows already agree (checked before this ran); this keeps a stray one right.
update public.consumers
   set full_name = nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '')
 where full_name is distinct from nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '');

-- ─── 3. one consumer write ───────────────────────────────────────────

-- p_mode 'insert' creates the consumers row; 'update' changes it, only while
-- every column in p_match still holds its value (null = is null). p_consumer
-- and p_instagram hold only the columns to write. Returns the consumers rows
-- written (0 = the match failed, nothing written). The Instagram half is an
-- upsert of only the fields given, skipped when every field is null and the
-- guest has no row (no row = no Instagram). Both halves commit or neither.
create or replace function public.consumer_write(
  p_mode text,
  p_id uuid,
  p_consumer jsonb default '{}'::jsonb,
  p_instagram jsonb default '{}'::jsonb,
  p_match jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_consumer jsonb := coalesce(p_consumer, '{}'::jsonb);
  v_instagram jsonb := coalesce(p_instagram, '{}'::jsonb);
  v_match jsonb := coalesce(p_match, '{}'::jsonb);
  v_bad text;
  v_cols text;
  v_sets text;
  v_count integer := 0;
begin
  if p_mode not in ('insert', 'update') then
    raise exception 'consumer_write: mode must be insert or update, got %', p_mode;
  end if;

  select k into v_bad
    from jsonb_object_keys(v_consumer) k
   where k not in (
     select a.attname
       from pg_attribute a
      where a.attrelid = 'public.consumers'::regclass
        and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
        and a.attname not in ('id', 'created_at', 'full_name')
   )
   limit 1;
  if v_bad is not null then
    raise exception 'consumer_write: unknown consumers column %', v_bad;
  end if;

  select k into v_bad
    from jsonb_object_keys(v_instagram) k
   where k not in (
     select a.attname
       from pg_attribute a
      where a.attrelid = 'public.consumer_instagram'::regclass
        and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
        and a.attname <> 'consumer_id'
   )
   limit 1;
  if v_bad is not null then
    raise exception 'consumer_write: unknown consumer_instagram column %', v_bad;
  end if;

  select string_agg(format('%I', k), ', ' order by k),
         string_agg(format('%1$I = r.%1$I', k), ', ' order by k)
    into v_cols, v_sets
    from jsonb_object_keys(v_consumer) k;

  if p_mode = 'insert' then
    if v_cols is null then
      insert into public.consumers (id) values (p_id);
    else
      execute format(
        'insert into public.consumers (id, %s) select $1, %s from jsonb_populate_record(null::public.consumers, $2)',
        v_cols, v_cols
      ) using p_id, v_consumer;
    end if;
    v_count := 1;
  else
    -- An update with no consumers column still checks the match (and that the row exists).
    execute format(
      'update public.consumers c set %s from jsonb_populate_record(null::public.consumers, $2) r '
        || 'where c.id = $1 and not exists ('
        || 'select 1 from jsonb_each_text($3) m where to_jsonb(c) ->> m.key is distinct from m.value)',
      coalesce(v_sets, 'id = c.id')
    ) using p_id, v_consumer, v_match;
    get diagnostics v_count = row_count;
  end if;

  if v_count > 0
     and v_instagram <> '{}'::jsonb
     and (
       exists (select 1 from public.consumer_instagram i where i.consumer_id = p_id)
       or exists (select 1 from jsonb_each(v_instagram) e where e.value <> 'null'::jsonb)
     ) then
    select string_agg(format('%I', k), ', ' order by k),
           string_agg(format('%1$I = excluded.%1$I', k), ', ' order by k)
      into v_cols, v_sets
      from jsonb_object_keys(v_instagram) k;
    execute format(
      'insert into public.consumer_instagram (consumer_id, %s) '
        || 'select $1, %s from jsonb_populate_record(null::public.consumer_instagram, $2) '
        || 'on conflict (consumer_id) do update set %s',
      v_cols, v_cols, v_sets
    ) using p_id, v_instagram;
  end if;

  return v_count;
end;
$function$;
revoke all on function public.consumer_write(text, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.consumer_write(text, uuid, jsonb, jsonb, jsonb) to service_role;
comment on function public.consumer_write(text, uuid, jsonb, jsonb, jsonb) is
  'MESITA-6169: the consumers half and the consumer_instagram half of one consumer write, in one transaction. Edge Functions only (writeConsumer in consumer-doc.ts).';

-- ─── 4. a closed account's sign-in links ─────────────────────────────

create or replace function public.consumer_auth_identities_delete(p_user uuid)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_count integer;
begin
  delete from auth.identities where user_id = p_user;
  get diagnostics v_count = row_count;
  -- Auth's admin update merges user_metadata key by key, so {} clears nothing:
  -- the provider's name, avatar_url and email are wiped here.
  update auth.users set raw_user_meta_data = '{}'::jsonb where id = p_user;
  return v_count;
end;
$function$;
revoke all on function public.consumer_auth_identities_delete(uuid) from public, anon, authenticated;
grant execute on function public.consumer_auth_identities_delete(uuid) to service_role;
comment on function public.consumer_auth_identities_delete(uuid) is
  'MESITA-6169: unlinks every sign-in (Google, Apple, phone, email) of a closed account, so the same provider account signs up as a new user. Edge Functions only.';
