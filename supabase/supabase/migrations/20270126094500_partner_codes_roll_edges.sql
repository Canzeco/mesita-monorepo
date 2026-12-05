-- MESITA-5934 — partner code renewal (MESITA-5784) is safe at its edges.
--
-- 1. One bad row cannot stop the daily roll. partner_codes_roll was one
--    UPDATE: a row that raised (a partner's new code inserted at the same
--    moment makes the renewed range overlap it, 23P01 from
--    partner_codes_one_live_per_partner) aborted every renewal of the day.
--    The roll now renews code by code; a row that raises is skipped, logged
--    with its code and SQLSTATE (raise warning), and counted as `skipped` in
--    the answer. Every other row is renewed.
--
-- 2. A renewal is capped at 30 days late. partner_code_renews now says a
--    code renews only while it is less than 30 days past its expires_at. The
--    roll runs daily, so a qualifying code is renewed within a day; the cap
--    only matters after the job was off (kill switch, outage). A job back
--    within 30 days renews what it missed, at the old date plus 12 months;
--    a code ended for 30 days or more stays expired and its partner, who has
--    read "expired" for a month, creates another. The checkout and the
--    consoles ask the same rule within their 25h grace, so they agree.
--
-- The grace the readers give a code past its date (25h, the longest wait for
-- the next 00:15 UTC run plus an hour) lives in
-- functions/_shared/partners/admin.ts PARTNER_CODE_RENEWAL_GRACE_MS.
--
-- Additive, safe to run twice: create or replace of the two functions; no
-- table and no job change. Grants are restated as they were.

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
       -- MESITA-5934: a renewal is at most 30 days late.
       and c.expires_at > now() - interval '30 days'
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
  'MESITA-5784, MESITA-5934: whether this partner code renews at its expires_at: not deactivated, less than 30 days past its date, its partner still in the program with no newer code, and a paid commission (pending or transferred) for it created in the 12 months before expires_at. The one rule partner_codes_roll, the checkout''s check and the consoles share. service_role only.';

-- ── The roll ───────────────────────────────────────────────────────────────

create or replace function public.partner_codes_roll()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_code record;
  v_renewed integer := 0;
  v_skipped integer := 0;
  v_let_expire integer;
begin
  for v_code in
    select c.id, c.code
      from public.partner_codes c
     where c.deactivated_at is null
       and c.expires_at <= now()
       and public.partner_code_renews(c.code)
     order by c.expires_at, c.id
  loop
    -- One code per block: a row that raises rolls back alone.
    begin
      -- 12 calendar months in UTC, whatever the session's time zone. The
      -- WHERE is read again on the locked row, so two runs at once renew a
      -- code once.
      update public.partner_codes c
         set expires_at = ((c.expires_at at time zone 'UTC') + interval '12 months') at time zone 'UTC',
             renewed_at = now()
       where c.id = v_code.id
         and c.deactivated_at is null
         and c.expires_at <= now()
         and public.partner_code_renews(c.code);
      if found then
        v_renewed := v_renewed + 1;
      end if;
    exception when others then
      v_skipped := v_skipped + 1;
      raise warning 'partner_codes_roll skipped code=% sqlstate=% error=%', v_code.code, sqlstate, sqlerrm;
    end;
  end loop;

  -- The codes that ended in the last day and do not renew: each is counted
  -- on the run after its date (and on a run again the same day).
  select count(*) into v_let_expire
    from public.partner_codes c
   where c.deactivated_at is null
     and c.expires_at <= now()
     and c.expires_at > now() - interval '1 day'
     and not public.partner_code_renews(c.code);

  raise log 'partner_codes_roll renewed=% let_expire=% skipped=%', v_renewed, v_let_expire, v_skipped;
  return jsonb_build_object('renewed', v_renewed, 'let_expire', v_let_expire, 'skipped', v_skipped);
end;
$function$;

revoke all on function public.partner_codes_roll() from public, anon, authenticated;
grant execute on function public.partner_codes_roll() to service_role;

comment on function public.partner_codes_roll() is
  'MESITA-5784, MESITA-5934: renews, code by code, every live partner code past its expires_at that partner_code_renews says earned (expires_at + 12 months, renewed_at = now()); leaves the rest expired. A code whose update raises (23P01 from a new code inserted at the same moment) is skipped and logged; the others still renew. Idempotent. Answers and logs { renewed, let_expire, skipped }. Run daily by pg_cron job partner-codes-roll. service_role only.';
