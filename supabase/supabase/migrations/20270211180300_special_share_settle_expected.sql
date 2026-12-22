-- MESITA-7725 — Settling a share names the amount the admin confirmed.
--
-- special_share_return_settle settled whatever was owed when it ran. A second
-- refund between the admin's read and the press raised it, and the whole new
-- amount was stored as returned to the place, with no undo. It now takes
-- p_expected_cents and refuses (amount_changed) when that is not what is owed.
--
-- The argument has a default, so the Edge Function deployed before this one,
-- which sends three arguments, keeps working until it is redeployed. The
-- three-argument form is dropped first: two forms would make that call
-- ambiguous. The body is 20270211180200's with the one check added.
--
-- Rollback: drop the four-argument form and re-run the function, its revoke,
-- its grant and its comment from 20270211180200_special_advances.sql.

drop function public.special_share_return_settle(uuid, text, uuid);

create function public.special_share_return_settle(p_purchase_id uuid, p_reference text, p_admin uuid, p_expected_cents bigint default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v public.wallet_purchases;
  v_owed bigint;
begin
  if p_purchase_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_reference is null or length(v_reference) > 200 then
    return jsonb_build_object('ok', false, 'code', 'reference_required');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.special_advance_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_special');
  end if;
  v_owed := coalesce(v.share_return_owed_cents, 0);
  if v_owed <= 0 then
    return jsonb_build_object('ok', false, 'code', 'nothing_owed');
  end if;
  -- The row is locked, so what is compared is what would be settled.
  if p_expected_cents is not null and p_expected_cents <> v_owed then
    return jsonb_build_object('ok', false, 'code', 'amount_changed', 'share_return_owed_cents', v_owed);
  end if;
  update public.wallet_purchases
     set share_return_settled_cents = share_return_settled_cents + v_owed,
         share_return_owed_cents = 0,
         share_return_settled_at = now(),
         share_return_reference = v_reference,
         updated_at = now()
   where id = v.id;
  -- The audit row names the purchase and the amount, never the reference.
  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('update', 'succeeded', v.place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-share-settle',
    jsonb_build_object('purchase_id', v.id, 'special_advance_id', v.special_advance_id, 'action', 'settle',
                       'settled_cents', v_owed, 'currency', v.currency, 'livemode', v.livemode));
  return jsonb_build_object('ok', true, 'purchase_id', v.id, 'place_id', v.place_id, 'settled_cents', v_owed,
                            'share_return_owed_cents', 0);
end;
$function$;
revoke all on function public.special_share_return_settle(uuid, text, uuid, bigint) from public, anon, authenticated;
grant execute on function public.special_share_return_settle(uuid, text, uuid, bigint) to service_role;
comment on function public.special_share_return_settle(uuid, text, uuid, bigint) is
  'MESITA-7718 (operator): records that Mesita returned to the place, by hand, the share it owed back on a refunded or disputed Special purchase: share_return_owed_cents goes to 0, the amount to share_return_settled_cents, with the time and p_reference. It moves no money. Codes: bad_request, reference_required, not_found, not_special, nothing_owed. Writes an audit row without the reference. Called by admin-special-share-settle. Service role only. MESITA-7725: p_expected_cents is the amount the admin confirmed; when it is not what is owed the answer is amount_changed with share_return_owed_cents, and nothing is written. Null settles what is owed.';
