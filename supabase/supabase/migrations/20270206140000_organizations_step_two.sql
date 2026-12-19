-- MESITA-7447 — organizations, step 2: a second proof asks instead of taking a
-- seat, the whole organization changes hands when the new owner accepts, and
-- an owner takes a place out only once its guests hold no credit there.
--
--   place_join_requests   one person asking to join the team of a place that
--                         already has an owner. Written by
--                         place_verification_approve, answered by
--                         organization_join_decide. It is never a seat.
--   organizations         logo_url; handover_to / handover_at: the member the
--                         owner offered it to, live for 30 days.
--   organization_places   closing_at: the owner is taking the place out and
--                         guests still hold credit there. While it is set the
--                         place sells no new credit; what guests hold spends.
--
-- place_members stays the only table a guard reads. Nothing here moves money.
--
-- Rollback: re-create place_member_leave (20270126095200), place_verification_approve (20261103210000, on
--           place_members), place_code_spend_and_approve (20270126095600) and
--           place_verification_decide (20270201150000); take
--           what the second patch below adds back out of its five functions; drop the functions, the columns and the
--           table.

-- ── Asking to join ─────────────────────────────────────────────────────────

create table public.place_join_requests (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  consumer_id uuid not null references public.consumers (id) on delete cascade,
  method text not null check (method in ('phone_code', 'review')),
  status text not null default 'waiting' check (status in ('waiting', 'accepted', 'declined', 'expired')),
  role text check (role in ('editor', 'viewer')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid,
  constraint place_join_requests_decided check ((status = 'waiting') = (decided_at is null)),
  constraint place_join_requests_role check ((status = 'accepted') = (role is not null))
);
create unique index place_join_requests_one_waiting on public.place_join_requests (place_id, consumer_id) where status = 'waiting';
create index place_join_requests_place_idx on public.place_join_requests (place_id, created_at);
create index place_join_requests_consumer_idx on public.place_join_requests (consumer_id);
alter table public.place_join_requests enable row level security;
revoke all on table public.place_join_requests from public, anon, authenticated;
grant all on table public.place_join_requests to service_role;
comment on table public.place_join_requests is
  'MESITA-7447: a person who proved they run a place that already has an owner, asking that owner to let them in. Never a seat. Waiting for 30 days, then it reads as expired. EF-only; written by place_verification_approve, answered by organization_join_decide.';

-- Answers waiting | declined (the owner said no in the last 30 days) | limit
-- (the place already got 10 requests in 30 days). The caller holds the place lock.
create or replace function internal.place_join_ask(p_place_id uuid, p_consumer_id uuid, p_method text)
 returns text
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  update public.place_join_requests set status = 'expired', decided_at = now()
   where place_id = p_place_id and status = 'waiting' and created_at <= now() - interval '30 days';
  if exists (select 1 from public.place_join_requests
              where place_id = p_place_id and consumer_id = p_consumer_id and status = 'waiting') then
    return 'waiting';
  end if;
  if exists (select 1 from public.place_join_requests
              where place_id = p_place_id and consumer_id = p_consumer_id and status = 'declined'
                and decided_at > now() - interval '30 days') then
    return 'declined';
  end if;
  if (select count(*) from public.place_join_requests
       where place_id = p_place_id and created_at > now() - interval '30 days') >= 10 then
    return 'limit';
  end if;
  insert into public.place_join_requests (place_id, consumer_id, method) values (p_place_id, p_consumer_id, p_method);
  return 'waiting';
end;
$function$;
revoke all on function internal.place_join_ask(uuid, uuid, text) from public, anon, authenticated;

-- What a proof gives: the owner seat while it is free, the seat the person
-- already has, or, since MESITA-7447, a request to the owner and no seat.
-- {ok, member_id, role, ask}: ok false = the request was already decided;
-- ask = place_join_ask's answer when no seat was given.
create or replace function internal.place_verification_grant(
  p_place_id uuid, p_consumer_id uuid, p_method text, p_request_id uuid, p_reviewer text, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
  v_role text;
  v_ask text;
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));

  if p_request_id is not null then
    update public.place_verification_requests
       set status = 'approved', decided_at = now(), reviewer_email = p_reviewer, decision_note = p_note
     where id = p_request_id and place_id = p_place_id and consumer_id = p_consumer_id
       and status = 'pending';
    if not found then
      return jsonb_build_object('ok', false);
    end if;
  end if;

  -- An expired owner no longer holds the place: free the owner seat.
  update public.place_members
     set revoked_at = now(), revoked_by = 'expired', updated_at = now()
   where place_id = p_place_id and role = 'owner' and revoked_at is null
     and expires_at <= now() and consumer_id <> p_consumer_id;

  select id, role into v_id, v_role from public.place_members
   where place_id = p_place_id and consumer_id = p_consumer_id and revoked_at is null;
  if v_id is not null then
    update public.place_members
       set method = p_method, verified_at = now(), expires_at = 'infinity'::timestamptz,
           note = coalesce(p_note, note), updated_at = now()
     where id = v_id;
  elsif internal.place_owner(p_place_id) is null then
    v_role := 'owner';
    insert into public.place_members (place_id, consumer_id, method, expires_at, note, role)
    values (p_place_id, p_consumer_id, p_method, 'infinity'::timestamptz, p_note, v_role)
    returning id into v_id;
  else
    v_ask := internal.place_join_ask(p_place_id, p_consumer_id, p_method);
  end if;

  update public.place_verification_requests
     set status = 'approved', decided_at = now(), reviewer_email = coalesce(p_reviewer, reviewer_email),
         decision_note = coalesce(decision_note, 'Verified by ' || p_method)
   where place_id = p_place_id and consumer_id = p_consumer_id and status = 'pending';

  return jsonb_build_object('ok', true, 'member_id', v_id, 'role', v_role, 'ask', v_ask);
end;
$function$;
revoke all on function internal.place_verification_grant(uuid, uuid, text, uuid, text, text) from public, anon, authenticated;

-- The same signature and answer as before: the seat's id, or null when the
-- request was already decided or, now, when the proof only asked to join.
create or replace function public.place_verification_approve(
  p_place_id uuid,
  p_consumer_id uuid,
  p_method text,
  p_days integer,
  p_request_id uuid default null,
  p_reviewer text default null,
  p_note text default null
)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if p_days is null or p_days < 1 or p_days > 730 then
    raise exception 'place_verification_approve: days out of range (%)', p_days;
  end if;
  return (internal.place_verification_grant(p_place_id, p_consumer_id, p_method, p_request_id, p_reviewer, p_note) ->> 'member_id')::uuid;
end;
$function$;

-- {ok, ask}: ask is absent when the code gave a seat.
create or replace function public.place_code_spend_and_approve(
  p_place_id uuid, p_consumer_id uuid, p_code_hash text, p_days integer
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v jsonb;
begin
  if p_days is null or p_days < 1 or p_days > 730 then
    raise exception 'place_code_spend_and_approve: days out of range (%)', p_days;
  end if;
  -- Only one request can delete the row; a later one finds nothing.
  delete from public.place_verification_codes
   where place_id = p_place_id and consumer_id = p_consumer_id and code_hash = p_code_hash;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  -- A failure here rolls the delete back with it: the code is not lost.
  v := internal.place_verification_grant(p_place_id, p_consumer_id, 'phone_code', null, null, null);
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'ask', v ->> 'ask'));
end;
$function$;

do $patch$
declare
  v_def text := pg_get_functiondef('public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid, integer)'::regprocedure);
  r record;
begin
  for r in
    select * from (values
      (E'  v_invites integer := 0;\n', E'  v_invites integer := 0;\n  v_grant jsonb;\n'),
      (E'    v_member_id := public.place_verification_approve(\n      v_req.place_id, v_req.consumer_id, ''review'', p_days, v_req.id, p_reviewer, p_note);\n    if v_member_id is null then\n',
       E'    v_grant := internal.place_verification_grant(\n      v_req.place_id, v_req.consumer_id, ''review'', v_req.id, p_reviewer, p_note);\n    if not (v_grant ->> ''ok'')::boolean then\n'),
      (E'    select role into v_role from public.place_members where id = v_member_id;\n', E'    v_role := v_grant ->> ''role'';\n'),
      (E'      ''role'', v_role, ''note'', p_note));\n  return jsonb_build_object(''ok'', true, ''code'', ''ok'', ''role'', v_role);\n',
       E'      ''role'', v_role, ''ask'', v_grant ->> ''ask'', ''note'', p_note));\n  return jsonb_build_object(''ok'', true, ''code'', ''ok'', ''role'', v_role, ''ask'', v_grant ->> ''ask'');\n'),
      (E'  v_member_id uuid;\n', '')
    ) as t (v_old, v_new)
  loop
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7447: place_verification_decide no longer reads the known way: %', r.v_old;
    end if;
    v_def := replace(v_def, r.v_old, r.v_new);
  end loop;
  execute v_def;
end
$patch$;

-- ── The organization's logo and its handover ───────────────────────────────

alter table public.organizations
  add column logo_url text check (logo_url ~ '^https://'),
  add column handover_to uuid references public.consumers (id) on delete set null,
  add column handover_at timestamptz;
create index organizations_handover_to_idx on public.organizations (handover_to) where handover_to is not null;
comment on column public.organizations.handover_to is
  'MESITA-7447: the member the owner offered the organization to. Nothing changes until they accept (organization_handover); an offer ends 30 days after handover_at.';

alter table public.organization_places add column closing_at timestamptz;
comment on column public.organization_places.closing_at is
  'MESITA-7447: since when the owner is taking the place out while guests still hold credit there. The place sells no new credit (internal.place_closing); organization_place_close clears it or finishes.';

-- The organization's places, locked in the one order every writer here takes,
-- then the organization. Null: a place joined or left meanwhile.
create or replace function internal.organization_lock(p_organization_id uuid)
 returns uuid[]
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_places uuid[];
begin
  select coalesce(array_agg(place_id order by place_id), '{}') into v_places
    from public.organization_places where organization_id = p_organization_id;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p::text)) from unnest(v_places) p;
  perform 1 from public.organizations where id = p_organization_id for update;
  if v_places is distinct from (select coalesce(array_agg(place_id order by place_id), '{}')
                                  from public.organization_places where organization_id = p_organization_id) then
    return null;
  end if;
  return v_places;
end;
$function$;
revoke all on function internal.organization_lock(uuid) from public, anon, authenticated;

-- Every place's owner seat moves to p_to and the old owner becomes an editor,
-- in one transaction. Each place's Stripe account and signature pause by the
-- triggers of MESITA-7108 until p_to confirms and signs.
create or replace function internal.organization_owner_move(p_organization_id uuid, p_places uuid[], p_to uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_held jsonb;
  v_place uuid;
begin
  select coalesce(jsonb_agg(to_jsonb(op)), '[]'::jsonb) into v_held
    from public.organization_places op where op.organization_id = p_organization_id;
  update public.organizations
     set owner_id = p_to, handover_to = null, handover_at = null, updated_at = now()
   where id = p_organization_id;
  foreach v_place in array p_places loop
    update public.place_members set role = 'editor', updated_at = now()
     where place_id = v_place and role = 'owner' and revoked_at is null;
    update public.place_members set role = 'owner', expires_at = 'infinity'::timestamptz, updated_at = now()
     where place_id = v_place and consumer_id = p_to and revoked_at is null;
    if not found then
      insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
      values (v_place, p_to, 'invite', 'infinity'::timestamptz, 'owner', 'Received with the organization');
    end if;
  end loop;
  -- A place without an owner for an instant left the organization (trigger
  -- place_members_organization): all of them go back as they were.
  insert into public.organization_places (place_id, organization_id, created_at, closing_at)
  select (x ->> 'place_id')::uuid, p_organization_id, (x ->> 'created_at')::timestamptz, (x ->> 'closing_at')::timestamptz
    from jsonb_array_elements(v_held) x
  on conflict (place_id) do update
    set organization_id = excluded.organization_id, created_at = excluded.created_at, closing_at = excluded.closing_at;
end;
$function$;
revoke all on function internal.organization_owner_move(uuid, uuid[], uuid) from public, anon, authenticated;

-- offer | cancel (the owner) · accept | decline (the member it was offered to)
-- · assign (Mesita staff, at once, when an owner can't be reached: the caller
-- checks who they are). Answers {ok, code}: ok | not_found | not_member |
-- no_offer | changed.
create or replace function public.organization_handover(
  p_organization_id uuid, p_action text, p_actor uuid, p_to uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_places uuid[];
  o public.organizations;
  v_to uuid;
begin
  if p_action is null or p_action not in ('offer', 'cancel', 'accept', 'decline', 'assign') then
    raise exception 'organization_handover: unknown action (%)', p_action;
  end if;
  v_places := internal.organization_lock(p_organization_id);
  if v_places is null then
    return jsonb_build_object('ok', false, 'code', 'changed');
  end if;
  select * into o from public.organizations where id = p_organization_id;
  if not found or (p_action in ('offer', 'cancel') and o.owner_id <> p_actor) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if p_action = 'cancel' then
    update public.organizations set handover_to = null, handover_at = null, updated_at = now() where id = o.id;
    return jsonb_build_object('ok', true, 'code', 'ok');
  end if;
  if p_action in ('accept', 'decline')
     and (o.handover_to is distinct from p_actor or o.handover_at <= now() - interval '30 days') then
    return jsonb_build_object('ok', false, 'code', 'no_offer');
  end if;
  if p_action = 'decline' then
    update public.organizations set handover_to = null, handover_at = null, updated_at = now() where id = o.id;
    return jsonb_build_object('ok', true, 'code', 'ok');
  end if;

  v_to := case when p_action = 'accept' then p_actor else p_to end;
  if v_to is null or v_to = o.owner_id or not exists (
    select 1 from public.place_members
     where consumer_id = v_to and place_id = any (v_places) and revoked_at is null and expires_at > now()
       -- Off the team and back since the offer: it was for the old seat.
       and (p_action <> 'accept' or created_at <= o.handover_at)
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
  if p_action = 'offer' then
    update public.organizations set handover_to = v_to, handover_at = now(), updated_at = now() where id = o.id;
  else
    perform internal.organization_owner_move(o.id, v_places, v_to);
  end if;
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;

-- ── The owner answers a request ────────────────────────────────────────────

-- p_role editor | viewer lets the person into every place of the organization;
-- null declines. Answers {ok, code}: ok | not_found (no such waiting request
-- on one of its places) | changed.
create or replace function public.organization_join_decide(
  p_organization_id uuid, p_request_id uuid, p_role text, p_actor uuid, p_by text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_places uuid[];
  v_consumer uuid;
begin
  if p_role is not null and p_role not in ('editor', 'viewer') then
    raise exception 'organization_join_decide: unknown role (%)', p_role;
  end if;
  v_places := internal.organization_lock(p_organization_id);
  if v_places is null then
    return jsonb_build_object('ok', false, 'code', 'changed');
  end if;
  update public.place_join_requests
     set status = case when p_role is null then 'declined' else 'accepted' end,
         role = p_role, decided_at = now(), decided_by = p_actor
   where id = p_request_id and place_id = any (v_places) and status = 'waiting'
     and created_at > now() - interval '30 days'
  returning consumer_id into v_consumer;
  if v_consumer is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_role is not null then
    perform internal.organization_seats_write(p_organization_id, v_consumer, p_role, p_by);
  end if;
  return jsonb_build_object('ok', true, 'code', 'ok', 'consumer_id', v_consumer);
end;
$function$;

-- ── Taking a place out ─────────────────────────────────────────────────────

create or replace function internal.place_closing(p_place_id uuid)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select exists (select 1 from public.organization_places where place_id = p_place_id and closing_at is not null);
$function$;
revoke all on function internal.place_closing(uuid) from public, anon, authenticated;
comment on function internal.place_closing(uuid) is
  'MESITA-7447: the owner is taking this place out of their organization, so it sells no new credit. Read where a missing signature is.';

-- Closing is asked on its own, beside the signature: a place whose balance
-- limit staff granted may sell with no contract row at all.
do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.wallet_open_purchase(jsonb, jsonb, bigint)'::regprocedure,
       E'  if exists (select 1 from public.loyalty_cards_contracts c\n              where c.commerce_account_id = v_account',
       E'  if internal.place_closing(v_place) or exists (select 1 from public.loyalty_cards_contracts c\n              where c.commerce_account_id = v_account'),
      ('public.place_credit_room_batch(uuid[], boolean)'::regprocedure,
       'case when exists (select 1 from public.loyalty_cards_contracts c',
       'case when internal.place_closing(p.id) or exists (select 1 from public.loyalty_cards_contracts c'),
      ('public.places_awaiting_signature(uuid[])'::regprocedure,
       '(not c.owner_current or internal.commerce_guarantor_missing(c.id));',
       E'(not c.owner_current or internal.commerce_guarantor_missing(c.id))\n  union\n  select op.place_id from public.organization_places op\n   where op.place_id = any(coalesce(p_place_ids, ''{}''::uuid[])) and op.closing_at is not null;'),
      -- One order for the place locks, the one organization_lock takes.
      ('public.place_invite_accept(text, uuid)'::regprocedure,
       E'       and p.status is distinct from ''archived''\n  loop\n',
       E'       and p.status is distinct from ''archived''\n     order by i.place_id\n  loop\n'),
      -- An offer ends with the seat of the person it was made to.
      ('public.organization_member_set(uuid, uuid, text, text)'::regprocedure,
       E'  perform internal.organization_seats_write(p_organization_id, p_consumer_id, p_role, p_by);\n',
       E'  perform internal.organization_seats_write(p_organization_id, p_consumer_id, p_role, p_by);\n  if p_role is null then\n    update public.organizations set handover_to = null, handover_at = null, updated_at = now()\n     where id = p_organization_id and handover_to = p_consumer_id;\n  end if;\n')
    ) as t (f, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.f);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7447: % no longer reads the known way', r.f;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;

-- The person was offered the places there were: one more ends the offer.
create or replace function internal.organization_places_end_offer()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  update public.organizations set handover_to = null, handover_at = null, updated_at = now()
   where id = new.organization_id and handover_to is not null;
  return null;
end;
$function$;
revoke all on function internal.organization_places_end_offer() from public, anon, authenticated;
create trigger organization_places_end_offer after insert on public.organization_places
  for each row execute function internal.organization_places_end_offer();

-- close: out at once when guests hold no credit and no money is moving there;
-- else the place starts Closing and sells no new credit, and the same call
-- finishes it once they spent it. cancel: back as it was. Answers {ok, code,
-- owed_cents, currency}: removed | closing | open | not_found | changed.
-- Leaving revokes every seat and open invite: the place is unclaimed again.
create or replace function public.organization_place_close(
  p_organization_id uuid, p_place_id uuid, p_owner uuid, p_action text, p_livemode boolean, p_by text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_places uuid[];
  v_state jsonb;
  v_owed bigint;
  v_currency text;
  r record;
begin
  if p_action is null or p_action not in ('close', 'cancel') or p_livemode is null then
    raise exception 'organization_place_close: bad call (%)', p_action;
  end if;
  v_places := internal.organization_lock(p_organization_id);
  if v_places is null then
    return jsonb_build_object('ok', false, 'code', 'changed');
  end if;
  if not (p_place_id = any (v_places))
     or not exists (select 1 from public.organizations where id = p_organization_id and owner_id = p_owner) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_action = 'cancel' then
    update public.organization_places set closing_at = null where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'open');
  end if;

  -- Bids, then the sale lock: the order commerce_account_terminate takes, so
  -- no sale lands between the amount read here and the close.
  perform 1 from public.wallet_bids b
    where b.status in ('live', 'accepting')
      and exists (select 1 from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = p_place_id)
    order by b.id for update;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  for r in
    select b.id from public.wallet_bids b
      join public.wallet_bid_places k on k.bid_id = b.id and k.place_id = p_place_id
     where b.status = 'live' order by b.id
  loop
    if exists (select 1 from public.wallet_bid_places k where k.bid_id = r.id and k.place_id <> p_place_id) then
      delete from public.wallet_bid_places where bid_id = r.id and place_id = p_place_id;
    else
      update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now() where id = r.id;
    end if;
  end loop;

  v_state := public.commerce_account_state(p_place_id, p_livemode);
  v_owed := case when coalesce(v_state ->> 'status', 'settled') = 'settled' then 0
                 else coalesce((v_state ->> 'owed_cents')::bigint, 0) end;
  v_currency := v_state ->> 'currency';
  -- The state reads the place's currency of today. Credit sold in another one
  -- is owed just the same (commerce_account_terminate: other_currency).
  if v_owed = 0 then
    select e.currency, sum(e.amount_cents) into v_currency, v_owed
      from public.wallet_entries e
     where e.commerce_account_id = internal.commerce_account_open_id(p_place_id) and e.livemode = p_livemode
     group by e.currency having sum(e.amount_cents) > 0
     order by e.currency limit 1;
    v_owed := coalesce(v_owed, 0);
    v_currency := coalesce(v_currency, v_state ->> 'currency');
  end if;
  if v_owed > 0 or v_state ->> 'in_flight' is not null
     or v_state ->> 'status' in ('payment_due', 'in_collection', 'clearing') then
    update public.organization_places set closing_at = coalesce(closing_at, now()) where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'closing', 'owed_cents', v_owed, 'currency', v_currency);
  end if;

  update public.place_invites set revoked_at = now()
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  update public.place_join_requests set status = 'expired', decided_at = now()
   where place_id = p_place_id and status = 'waiting';
  -- The trigger place_members_organization takes the place out with its owner.
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null;
  return jsonb_build_object('ok', true, 'code', 'removed');
end;
$function$;

-- An owner leaves a place only by taking it out above, so guests' credit is
-- never left with nobody behind it.
create or replace function internal.place_is_held(p_place_id uuid)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select exists (select 1 from public.organization_places where place_id = p_place_id);
$function$;
revoke all on function internal.place_is_held(uuid) from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('public.place_member_leave(uuid, uuid)'::regprocedure);
  v_old constant text := E'  if v_role = ''owner'' then\n';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'MESITA-7447: place_member_leave no longer reads the known way';
  end if;
  execute replace(v_def, v_old,
    v_old || E'    if internal.place_is_held(p_place_id) then\n      return ''take_out'';\n    end if;\n');
end
$patch$;

-- Only an organization that holds no place: each place goes through the close.
create or replace function public.organization_delete(p_organization_id uuid, p_owner uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_places uuid[] := internal.organization_lock(p_organization_id);
begin
  if not exists (select 1 from public.organizations where id = p_organization_id and owner_id = p_owner) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_places is null or cardinality(v_places) > 0 then
    return jsonb_build_object('ok', false, 'code', 'has_places');
  end if;
  delete from public.organizations where id = p_organization_id;
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;

do $grants$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.organization_handover(uuid, text, uuid, uuid)'::regprocedure,
    'public.organization_join_decide(uuid, uuid, text, uuid, text)'::regprocedure,
    'public.organization_place_close(uuid, uuid, uuid, text, boolean, text)'::regprocedure,
    'public.organization_delete(uuid, uuid)'::regprocedure,
    'public.place_verification_approve(uuid, uuid, text, integer, uuid, text, text)'::regprocedure,
    'public.place_code_spend_and_approve(uuid, uuid, text, integer)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$grants$;
comment on function public.organization_handover(uuid, text, uuid, uuid) is
  'MESITA-7447: offers a whole organization to a member, who must accept; then every place''s owner seat moves at once. Service role only.';
comment on function public.organization_join_decide(uuid, uuid, text, uuid, text) is
  'MESITA-7447: the owner accepts a join request as editor or viewer, or declines it. Service role only.';
comment on function public.organization_place_close(uuid, uuid, uuid, text, boolean, text) is
  'MESITA-7447: takes a place out of an organization, at once or after guests spend the credit they hold there. Service role only.';
comment on function public.organization_delete(uuid, uuid) is
  'MESITA-7447: deletes an organization that holds no place. Service role only.';
