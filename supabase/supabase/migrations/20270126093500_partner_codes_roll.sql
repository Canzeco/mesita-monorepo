-- MESITA-5784 — a partner code that earned in its 12 months renews itself for
-- 12 more; one that did not expires. Pato, 2026-12-04 (Genesis I2, point 20;
-- open question 12): "A code expires after 12 months. It renews itself if the
-- partner is still active; otherwise it expires and the partner creates
-- another." Active = at least one paid purchase used the code in those 12
-- months.
--
-- Before: a code got expires_at 12 months out at creation (MESITA-5743) and
-- nothing moved it, so every code read "This code has expired" on its date.
--
-- Two functions and one job, no table change:
--
--   partner_code_renews(code)  the one rule: the code is not deactivated, its
--                              partner is still in the program and has made
--                              no newer code, and partner_commissions holds a
--                              paid row (pending or transferred; never void,
--                              reversed or owed_back) for this code created in
--                              the 12 months before its expires_at. The roll
--                              uses it, and so does the checkout's check
--                              (_shared/partners/code.ts) for a code past its
--                              date by less than a day, so a code that will
--                              renew never reads expired while it waits for
--                              the next daily run.
--   partner_codes_roll()       every live code past its expires_at that
--                              renews gets expires_at + 12 months (UTC
--                              calendar months, the same row) and renewed_at
--                              now(); every other one stays expired, and its
--                              partner can create another. Answers and logs
--                              { renewed, let_expire }.
--   partner-codes-roll         pg_cron, 00:15 UTC every day; plain SQL, no
--                              Edge Function, since it calls no outside
--                              service. Its runs are in cron.job_run_details.
--
-- Idempotent: a renewed code's new date is in the future, so a second run
-- finds nothing to do. Two runs at once cannot renew a code twice: the UPDATE
-- re-reads `expires_at <= now()` on the locked row after the first commits.
-- A partner who made a new code is never renewed on the old one (the
-- exclusion constraint partner_codes_one_live_per_partner would refuse two
-- live codes).
--
-- KILL SWITCH: select cron.unschedule('partner-codes-roll');
-- With the job off codes simply expire on their date, as before; the check's
-- one-day grace still lets a qualifying code work for a day.
--
-- Additive, safe to run twice: create or replace, and the job is unscheduled
-- before it is scheduled.

-- ── The rule ───────────────────────────────────────────────────────────────

create or replace function public.partner_code_renews(p_code text)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1
      from public.partner_codes c
      join public.partners p on p.id = c.partner_id
     where c.code = p_code
       and c.deactivated_at is null
       and p.deactivated_at is null
       -- The partner moved on: a newer code is theirs, the old one ends.
       and not exists (
         select 1 from public.partner_codes n
          where n.partner_id = c.partner_id and n.created_at > c.created_at
       )
       -- At least one paid purchase used the code in its last 12 months.
       and exists (
         select 1 from public.partner_commissions m
          where m.partner_id = c.partner_id
            and m.code = c.code
            and m.status in ('pending', 'transferred')
            and m.created_at >= c.expires_at - interval '12 months'
            and m.created_at < c.expires_at
       )
  );
$function$;

revoke all on function public.partner_code_renews(text) from public, anon, authenticated;
grant execute on function public.partner_code_renews(text) to service_role;

comment on function public.partner_code_renews(text) is
  'MESITA-5784: whether this partner code renews at its expires_at: not deactivated, its partner still in the program with no newer code, and a paid commission (pending or transferred) for it created in the 12 months before expires_at. The one rule partner_codes_roll and the checkout''s check share. service_role only.';

-- ── The roll ───────────────────────────────────────────────────────────────

create or replace function public.partner_codes_roll()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_renewed integer;
  v_let_expire integer;
begin
  -- 12 calendar months in UTC, whatever the session's time zone.
  update public.partner_codes c
     set expires_at = ((c.expires_at at time zone 'UTC') + interval '12 months') at time zone 'UTC',
         renewed_at = now()
   where c.deactivated_at is null
     and c.expires_at <= now()
     and public.partner_code_renews(c.code);
  get diagnostics v_renewed = row_count;

  -- The codes that ended in the last day and do not renew: each is counted
  -- on the run after its date (and on a run again the same day).
  select count(*) into v_let_expire
    from public.partner_codes c
   where c.deactivated_at is null
     and c.expires_at <= now()
     and c.expires_at > now() - interval '1 day'
     and not public.partner_code_renews(c.code);

  raise log 'partner_codes_roll renewed=% let_expire=%', v_renewed, v_let_expire;
  return jsonb_build_object('renewed', v_renewed, 'let_expire', v_let_expire);
end;
$function$;

revoke all on function public.partner_codes_roll() from public, anon, authenticated;
grant execute on function public.partner_codes_roll() to service_role;

comment on function public.partner_codes_roll() is
  'MESITA-5784: renews every live partner code past its expires_at that partner_code_renews says earned (expires_at + 12 months, renewed_at = now()); leaves the rest expired. Idempotent. Answers and logs { renewed, let_expire }. Run daily by pg_cron job partner-codes-roll. service_role only.';

-- ── The job ────────────────────────────────────────────────────────────────

select cron.unschedule('partner-codes-roll')
where exists (select 1 from cron.job where jobname = 'partner-codes-roll');

select cron.schedule(
  'partner-codes-roll',
  '15 0 * * *',
  $$select public.partner_codes_roll()$$
);

do $$
begin
  if (select count(*) from cron.job where jobname = 'partner-codes-roll' and schedule = '15 0 * * *' and active) <> 1 then
    raise exception 'MESITA-5784: the partner-codes-roll cron job is missing after apply';
  end if;
end $$;
