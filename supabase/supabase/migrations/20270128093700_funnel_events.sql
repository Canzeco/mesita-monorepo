-- MESITA-6390 — funnel_events: one raw row per step of a funnel, written by
-- the Edge Function that runs the step, never by a client.
--
-- Pricing plan, first batch (Pato, 2026-12-08). Before paid adds go live,
-- four weeks of "places added per week" are counted as the baseline the 50%
-- alarm compares against. Rules §2: analytics are computed, never stored, so
-- this keeps only raw events; Admin › Pricing's read counts them on load.
--
--   funnel   'add' now; 'upgrade' later (its steps land with its issue)
--   flow_id  one add, minted by an Edge Function for one signed-in user
--   user_id  that user; the flow is theirs alone
--   place_id the place the step concerns, once there is one (no foreign
--            key: the history outlives a place, as place_open_events)
--   door     who added: 'consumer' (the phone) or 'business' (Add and claim)
--   step     add: add_started · tier_shown · checkout_started · add_paid ·
--            place_added · add_abandoned
--
-- unique (funnel, flow_id, step): one row per flow per step, so a replayed
-- step writes nothing. funnel_step() is the one writer: it refuses a flow
-- another user owns, and a later step of a flow nobody started.
--
-- place_creation_payments.funnel_flow_id ties a paid add's payment row to its
-- flow, so the moves to paid, created and expired write their steps.
--
-- EF-only (RLS on, no policy, client roles hold nothing); the reset wipes
-- it like every non-survivor table; closing an account nulls user_id.

create table if not exists public.funnel_events (
  id         bigint generated always as identity primary key,
  funnel     text not null check (funnel in ('add', 'upgrade')),
  flow_id    uuid not null,
  user_id    uuid references auth.users(id) on delete set null,
  place_id   uuid,
  door       text check (door is null or door in ('consumer', 'business')),
  step       text not null,
  created_at timestamptz not null default now(),
  constraint funnel_events_add_step_check check (
    funnel <> 'add'
    or step in ('add_started', 'tier_shown', 'checkout_started', 'add_paid', 'place_added', 'add_abandoned')
  ),
  constraint funnel_events_one_step unique (funnel, flow_id, step)
);

comment on table public.funnel_events is
  'One raw row per funnel step (MESITA-6390), unique per (funnel, flow_id, step). Written only by funnel_step() from the Edge Function that runs the step; counted on load by admin-pricing-get. EF-only (service_role).';

create index if not exists funnel_events_funnel_created_idx
  on public.funnel_events (funnel, created_at desc);
create index if not exists funnel_events_user_id_idx
  on public.funnel_events (user_id);

alter table public.funnel_events enable row level security;
revoke all on table public.funnel_events from public, anon, authenticated;
grant all on table public.funnel_events to service_role;
revoke all on sequence public.funnel_events_id_seq from public, anon, authenticated;
grant all on sequence public.funnel_events_id_seq to service_role;

alter table public.place_creation_payments
  add column if not exists funnel_flow_id uuid;

comment on column public.place_creation_payments.funnel_flow_id is
  'MESITA-6390: the add flow this payment belongs to (funnel_events.flow_id); its moves to paid, created and expired write add_paid, place_added and add_abandoned.';

-- One step of one flow. {ok, code}:
--   written       the row is in
--   replayed      the flow already had this step: nothing written
--   not_yours     another user owns the flow: nothing written
--   unknown_flow  a later step of a flow nobody started: nothing written
create or replace function public.funnel_step(
  p_funnel   text,
  p_flow_id  uuid,
  p_user_id  uuid,
  p_step     text,
  p_place_id uuid default null,
  p_door     text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_first text := case p_funnel when 'add' then 'add_started' when 'upgrade' then 'upgrade_started' end;
  v_any   boolean;
  v_other boolean;
  v_id    bigint;
begin
  if p_flow_id is null or p_user_id is null or v_first is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  -- One flow's steps in order: a start racing its own next step cannot
  -- both read "nobody started".
  perform pg_advisory_xact_lock(hashtextextended('funnel_step:' || p_funnel || ':' || p_flow_id::text, 0));

  select count(*) > 0, coalesce(bool_or(e.user_id is distinct from p_user_id), false)
    into v_any, v_other
    from public.funnel_events e
   where e.funnel = p_funnel and e.flow_id = p_flow_id;

  if v_other then
    return jsonb_build_object('ok', false, 'code', 'not_yours');
  end if;
  if not v_any and p_step <> v_first then
    return jsonb_build_object('ok', false, 'code', 'unknown_flow');
  end if;

  insert into public.funnel_events (funnel, flow_id, user_id, place_id, door, step)
  values (p_funnel, p_flow_id, p_user_id, p_place_id, p_door, p_step)
  on conflict (funnel, flow_id, step) do nothing
  returning id into v_id;

  if v_id is null then
    return jsonb_build_object('ok', true, 'code', 'replayed');
  end if;
  return jsonb_build_object('ok', true, 'code', 'written');
end;
$function$;

revoke all on function public.funnel_step(text, uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.funnel_step(text, uuid, uuid, text, uuid, text) to service_role;
