-- MESITA-5550 (Genesis M1, point 24): rejecting a credit line request needs a
-- reason, the one the owner reads.
--
-- admin_decide_credit_line let a reject through with no note. Now a reject
-- with an empty note answers note_required, the answer End already gives,
-- and writes nothing. Approve and End are unchanged.
--
-- The function only: same signature, same answer shape, no table change.
-- create or replace keeps its grants (service_role only); they are restated
-- so the file stands alone. Rows rejected before this keep their null note.

create or replace function public.admin_decide_credit_line(
  p_line_id uuid, p_action text, p_note text, p_admin uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_charging boolean;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_before bigint;
  v_after bigint;
begin
  if p_action not in ('approve', 'reject', 'end') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_line from public.place_credit_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_before := public.place_credit_limit(v_line.place_id, v_line.livemode);

  if p_action in ('approve', 'reject') then
    if v_line.status <> 'pending' then
      return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', v_line.status);
    end if;
    if p_action = 'reject' and v_note is null then
      return jsonb_build_object('ok', false, 'code', 'note_required');
    end if;
    if p_action = 'approve' then
      select upper(currency) into v_place_currency from public.places where id = v_line.place_id;
      if v_place_currency is distinct from v_line.currency then
        return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                  'line_currency', v_line.currency, 'place_currency', v_place_currency);
      end if;
      select exists (select 1 from public.place_payment_accounts a
                      where a.place_id = v_line.place_id and a.charges_enabled and a.livemode = v_line.livemode)
        into v_charging;
      if not v_charging then
        return jsonb_build_object('ok', false, 'code', 'stripe_not_charging');
      end if;
    end if;
    update public.place_credit_lines
       set status = case p_action when 'approve' then 'approved' else 'rejected' end,
           decided_by = p_admin, decided_at = now(), decision_note = v_note
     where id = p_line_id;
  else
    if v_line.status <> 'approved' or v_line.ended_at is not null then
      return jsonb_build_object('ok', false, 'code', 'not_approved',
                                'status', case when v_line.ended_at is not null then 'ended' else v_line.status end);
    end if;
    if v_note is null then
      return jsonb_build_object('ok', false, 'code', 'note_required');
    end if;
    update public.place_credit_lines
       set ended_at = now(), ended_by = p_admin, end_note = v_note
     where id = p_line_id;
  end if;
  v_after := public.place_credit_limit(v_line.place_id, v_line.livemode);
  return jsonb_build_object('ok', true, 'line_id', p_line_id, 'place_id', v_line.place_id,
                            'limit_before_cents', v_before, 'limit_after_cents', v_after);
end;
$function$;
revoke all on function public.admin_decide_credit_line(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_decide_credit_line(uuid, text, text, uuid) to service_role;
comment on function public.admin_decide_credit_line(uuid, text, text, uuid) is
  'MESITA-5409, MESITA-5550 (operator): approve or reject a pending line, or end an approved one, under the row lock. Approve re-checks that the place''s Stripe account charges in the line''s livemode and that the place''s currency is the line''s, and is live at once. Reject and End need a note, the reason the place reads. Answers { ok, limit_before_cents, limit_after_cents } or { ok: false, code: bad_request | not_found | not_pending | not_approved | currency_mismatch | stripe_not_charging | note_required }. Called by admin-credit-line-decide. Service role only.';
