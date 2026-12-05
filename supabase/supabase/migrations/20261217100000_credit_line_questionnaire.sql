-- MESITA-5598 (Genesis A3, point 25): a credit line request carries the
-- questionnaire's answers, stored with the request and frozen.
--
-- place_credit_lines.questionnaire holds the request's questionnaire as it
-- was asked and answered: a jsonb array of { key, label, value, display },
-- one per question of the day, written once by business-credit-line-request
-- (the list lives in _shared/business/credit-questionnaire.ts). The guard
-- trigger place_credit_lines_guard (internal.place_credit_lines_guard) refuses any later change to it, with the
-- other signed terms. admin_credit_lines returns it for Admin › Manage ›
-- Credit lines.
--
-- Additive and safe on live data: the column is nullable with no default, so
-- every existing line (requests sent before this, carried-over and granted
-- lines) reads null and no row is rewritten. Nothing is dropped, renamed or
-- tightened. Safe to run twice.

-- ━━━ 1. The column ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.place_credit_lines
  add column if not exists questionnaire jsonb;

comment on column public.place_credit_lines.questionnaire is
  'MESITA-5598: the credit request questionnaire as it was asked and answered: an array of { key, label, value, display }, one per question of the day (_shared/business/credit-questionnaire.ts). Written once by business-credit-line-request and frozen by place_credit_lines_guard. Null on a line sent without one (before the questionnaire, carried-over and granted lines).';

-- An array, and small: ten short answers are under 3 kB; the door refuses
-- longer ones long before this does.
alter table public.place_credit_lines
  drop constraint if exists place_credit_lines_questionnaire_shape;
alter table public.place_credit_lines
  add constraint place_credit_lines_questionnaire_shape
  check (questionnaire is null
         or (jsonb_typeof(questionnaire) = 'array' and octet_length(questionnaire::text) <= 16000));

-- ━━━ 2. The guard: the answers are frozen with the signed terms ━━━━━━━━━━━━
--
-- The function of 20261202060000_credit_lines.sql with one more frozen field.
-- It lives in schema internal since 20261204220000_sweep_internal_indexes.sql
-- (trigger functions are not callable through the API). The trigger itself is
-- unchanged: it names this function.

create or replace function internal.place_credit_lines_guard()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if (new.place_id, new.livemode, new.request_id, new.usd_cents, new.currency, new.fx_rate, new.fx_date,
      new.fx_source, new.local_cents, new.fee_min_bps, new.fee_max_bps, new.fee_bps, new.terms_version,
      new.text_sha256, new.signed_by, new.signed_by_email, new.signed_at)
     is distinct from
     (old.place_id, old.livemode, old.request_id, old.usd_cents, old.currency, old.fx_rate, old.fx_date,
      old.fx_source, old.local_cents, old.fee_min_bps, old.fee_max_bps, old.fee_bps, old.terms_version,
      old.text_sha256, old.signed_by, old.signed_by_email, old.signed_at) then
    raise exception 'a credit line''s signed terms never change' using errcode = '23514';
  end if;
  -- MESITA-5598: null → answers is refused too, so a line sent without a
  -- questionnaire never gains one later.
  if new.questionnaire is distinct from old.questionnaire then
    raise exception 'a credit line''s questionnaire answers never change' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and old.status <> 'pending' then
    raise exception 'a credit line leaves pending once (% → %)', old.status, new.status using errcode = '23514';
  end if;
  if old.ended_at is not null and new.ended_at is distinct from old.ended_at then
    raise exception 'an ended credit line stays ended' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function internal.place_credit_lines_guard() from public, anon, authenticated;

-- ━━━ 3. Admin › Manage › Credit lines reads the answers ━━━━━━━━━━━━━━━━━━━━
--
-- The function of 20261203080000_place_sql_readers.sql with one more key per
-- line, 'questionnaire'. Same signature and grants (service role only).

create or replace function public.admin_credit_lines(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with lines as (
    select l.* from public.place_credit_lines l where l.livemode = p_livemode
  ),
  facts as (
    select p.id, upper(p.currency) as currency, p.created_at,
           pp.name as name,
           exists (select 1 from public.place_payment_accounts a
                    where a.place_id = p.id and a.charges_enabled and a.livemode = p_livemode) as stripe_charging,
           public.place_credit_limit(p.id, p_livemode) as limit_cents,
           greatest(public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint, 0) as outstanding_cents
      from public.places p
      left join public.places pp on pp.id = p.id
     where p.id in (select place_id from lines)
  ),
  sales as (
    select w.place_id,
           coalesce(sum(w.amount_cents) filter (where w.paid_at >= now() - interval '30 days'
                                                and w.status in ('paid', 'partly_refunded', 'needs_review')), 0)::bigint as sales_30d_cents,
           count(*) filter (where w.status in ('refunded', 'partly_refunded') and w.paid_at >= now() - interval '90 days')::integer as refunds_90d,
           count(*) filter (where w.dispute_status is not null and w.disputed_at >= now() - interval '90 days')::integer as disputes_90d
      from public.wallet_purchases w
     where w.livemode = p_livemode and w.place_id in (select id from facts)
     group by w.place_id
  )
  select jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'place_id', l.place_id, 'place_name', pl.name,
        'usd_cents', l.usd_cents, 'currency', l.currency, 'local_cents', l.local_cents,
        'fx_rate', l.fx_rate, 'fx_date', l.fx_date, 'fx_source', l.fx_source,
        'fee_min_bps', l.fee_min_bps, 'fee_max_bps', l.fee_max_bps, 'fee_bps', l.fee_bps,
        'terms_version', l.terms_version, 'status', l.status,
        'signed_at', l.signed_at, 'signed_by_email', l.signed_by_email,
        'decided_at', l.decided_at, 'decision_note', l.decision_note,
        'ended_at', l.ended_at, 'end_note', l.end_note,
        'place_currency', pl.currency, 'stripe_charging', pl.stripe_charging,
        'limit_cents', pl.limit_cents, 'outstanding_cents', pl.outstanding_cents,
        'place_created_at', pl.created_at,
        'sales_30d_cents', coalesce(s.sales_30d_cents, 0),
        'refunds_90d', coalesce(s.refunds_90d, 0),
        'disputes_90d', coalesce(s.disputes_90d, 0),
        'questionnaire', l.questionnaire)
      order by (l.status = 'pending') desc, l.signed_at desc, l.id)
      from lines l
      join facts pl on pl.id = l.place_id
      left join sales s on s.place_id = l.place_id), '[]'::jsonb));
$function$;
revoke all on function public.admin_credit_lines(boolean) from public, anon, authenticated;
grant execute on function public.admin_credit_lines(boolean) to service_role;
comment on function public.admin_credit_lines(boolean) is
  'MESITA-5409 (operator): every credit line in one livemode, pending first, each with its place''s risk signals (account age = places.created_at, Stripe charging, current limit, outstanding, 30-day voucher sales, 90-day refunds and disputes) and, since MESITA-5598, its questionnaire answers (null on a line sent without one), in one query. Read by admin-credit-lines-list. Service role only.';
