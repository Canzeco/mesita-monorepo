-- MESITA-5690 (Genesis M1; A2): Admin › Manage › Credit lines shows who
-- decided each request and when, and how the place used its earlier lines.
--
-- The log is the columns place_credit_lines already holds (decided_by,
-- decided_at, decision_note, ended_by, ended_at, end_note), written by
-- admin_decide_credit_line and admin_grant_credit_line. admin_credit_lines
-- returned the times and the notes but not the people, and the place's total
-- outstanding but not each line's share of it. It now returns, per line:
--
--   * decided_by_email: the email of the account in decided_by (Mesita staff
--     for approved and rejected, the place's own person for withdrawn). A
--     granted line falls back to the email stored at the grant
--     (signed_by_email). Null when the account is gone or none was stored.
--   * ended_by_email: the email of the account in ended_by, null likewise.
--   * used_cents, remaining_cents: the line's row in place_credit_line_chain.
--     Null on a line that is not live (pending, rejected, withdrawn, ended,
--     or in a currency the place no longer has): the chain has no row for it.
--
-- The function of 20261217100000_credit_line_questionnaire.sql with four more
-- keys per line. Same signature, same grants (service role only), no table
-- change, no data written: safe on live data and safe to run twice.
--
-- Rollback: restore admin_credit_lines from
-- 20261217100000_credit_line_questionnaire.sql.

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
  ),
  -- Each live line's use, once per place.
  chain as (
    select c.line_id, c.used_cents, c.remaining_cents
      from facts f
     cross join lateral public.place_credit_line_chain(f.id, p_livemode) c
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
        || jsonb_build_object(
        'decided_by_email', coalesce(du.email::text, case when l.fx_source = 'manual' then l.signed_by_email end),
        'ended_by_email', eu.email::text,
        'used_cents', c.used_cents, 'remaining_cents', c.remaining_cents)
      order by (l.status = 'pending') desc, l.signed_at desc, l.id)
      from lines l
      join facts pl on pl.id = l.place_id
      left join sales s on s.place_id = l.place_id
      left join chain c on c.line_id = l.id
      left join auth.users du on du.id = l.decided_by
      left join auth.users eu on eu.id = l.ended_by), '[]'::jsonb));
$function$;
revoke all on function public.admin_credit_lines(boolean) from public, anon, authenticated;
grant execute on function public.admin_credit_lines(boolean) to service_role;
comment on function public.admin_credit_lines(boolean) is
  'MESITA-5409 (operator): every credit line in one livemode, pending first, each with its place''s risk signals (account age = places.created_at, Stripe charging, current limit, outstanding, 30-day voucher sales, 90-day refunds and disputes), since MESITA-5598 its questionnaire answers (null on a line sent without one), and since MESITA-5690 who decided and who ended it (decided_by_email, ended_by_email: the account''s email, null when the account is gone) and, for a live line, its used_cents and remaining_cents from place_credit_line_chain (null on a line that is not live), in one query. Read by admin-credit-lines-list. Service role only.';
