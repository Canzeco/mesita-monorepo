-- MESITA-7191: anyone who phones Mesita Line can book a table. A reservation
-- needs an owner, so a calling number with no verified account gets one: a
-- consumers row (and its Auth user, with no phone, so it is never Verified
-- and nobody can sign in to it) that only holds the tables booked by phone.
--
--   consumers.line_phone   the calling number, E.164, on an account the line
--                          made; null on every account a person made. Unique:
--                          one number, one such account
--   consumer_line_claim    once a person proves that number by SMS, the
--                          tables become theirs and the line's account goes
--
-- EF-only, additive.
--
-- Rollback: drop the function and the column.

alter table public.consumers add column line_phone text
  constraint consumers_line_phone_check check (line_phone ~ '^\+[0-9]{8,15}$');
comment on column public.consumers.line_phone is
  'MESITA-7191: set only on an account Mesita Line made for a caller with no account: the number that called, E.164. Null on every account a person made. Unverified: a caller id can be faked, so nothing is ever read out to it.';
create unique index consumers_line_phone_key on public.consumers (line_phone) where line_phone is not null;

-- The caller must already know p_phone is proved by p_consumer_id (the Auth
-- user's own phone); this only moves the rows. Answers how many tables moved.
create or replace function public.consumer_line_claim(p_consumer_id uuid, p_phone text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_line uuid;
  v_count integer := 0;
begin
  select id into v_line
    from public.consumers
   where line_phone = p_phone and id <> p_consumer_id
     for update;
  if v_line is null then
    return 0;
  end if;

  update public.reservations set consumer_id = p_consumer_id where consumer_id = v_line;
  get diagnostics v_count = row_count;

  -- Nothing but tables ever hangs off a line account; its notices go with it.
  delete from auth.users where id = v_line;
  return v_count;
end;
$function$;
revoke all on function public.consumer_line_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.consumer_line_claim(uuid, text) to service_role;
comment on function public.consumer_line_claim(uuid, text) is
  'MESITA-7191: gives a person the tables booked by phone under the number they just proved by SMS, and deletes the account Mesita Line made for it. Service role only; the caller checks the phone is proved.';
