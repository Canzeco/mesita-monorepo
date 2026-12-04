-- MESITA-5452 6c (MESITA-5507): the copies go. pay_bills is the bill from open
-- to paid or ended (MESITA-5506 switched every reader and writer to it), so
-- guest_pay_attempts, pay_tabs, the pay_guest_* / pay_tab_* functions,
-- guest_pay_phase, the two pay_tabs triggers, wallet_card_held,
-- pay_bills.attempt_id, the tab_id columns and the pay_guest_codes view leave.
-- A bill accepted through the old functions in the 6b deploy window is folded
-- in first, the same way 6b folded the rest.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
  lock table public.pay_bills, public.guest_pay_attempts, public.pay_tabs, public.pay_codes,
             public.wallet_payments, public.wallet_entries in access exclusive mode;
end $lock$;

-- ── The deploy window's stragglers, folded like 6b ─────────────────────────

update public.pay_bills b
   set tender = a.tender, credit_cents = a.credit_cents, cash_cents = a.cash_cents, card_cents = a.card_cents,
       held_at = a.held_at, charging_at = a.charging_at, needs_review_at = a.needs_review_at, ending_at = a.ending_at,
       cashback_line = a.cashback_line, cashback_bps = a.cashback_bps,
       token_hash = a.token_hash, prev_token_hash = a.prev_token_hash, prev_token_until = a.prev_token_until,
       confirmed_key_hash = a.confirmed_key_hash, guest_label = a.guest_label, ticket = t.ticket,
       end_reason = case when a.status = 'released' then a.end_reason end,
       paid_at = case when a.status = 'closed' then coalesce(t.paid_at, a.charging_at, b.updated_at) end,
       status = case a.status
                  when 'closed' then 'paid'
                  when 'released' then case when a.end_reason = 'expired' then 'expired' else 'cancelled' end
                  else b.status end
  from public.guest_pay_attempts a
  left join public.pay_tabs t on t.id = a.tab_id
 where a.id = b.attempt_id and b.tender is null;

update public.wallet_payments w
   set bill_id = b.id
  from public.guest_pay_attempts a
  join public.pay_bills b on b.attempt_id = a.id
 where w.bill_id is null and (w.id = a.payment_id or (a.tab_id is not null and w.tab_id = a.tab_id));

-- An accepted or paid bill names how it was paid; a guest has one live
-- accepted bill at a time (was guest_pay_attempts_one_open).
alter table public.pay_bills add constraint pay_bills_paid_has_tender
  check (status <> all (array['accepted', 'paid']) or tender is not null);
create unique index pay_bills_one_accepted on public.pay_bills (consumer_id, livemode) where status = 'accepted';

-- ── The functions of the copies ─────────────────────────────────────────────

-- A settled payment no longer finishes a tab's signature (pay_tab_finish_signing
-- goes below; no card pays a bill, MESITA-4708).
create or replace function public.wallet_settle_payment(p_payment_id uuid, p_payment_intent text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.wallet_payments;
  v_paid_at timestamptz := now();
begin
  select * into v from public.wallet_payments where id = p_payment_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.paid_at is not null then
    return jsonb_build_object('ok', true, 'outcome', 'already_paid', 'payment_id', v.id, 'status', v.status,
      'credit_cents', v.credit_cents, 'card_cents', v.card_cents, 'tip_cents', v.tip_cents,
      'currency', v.currency, 'paid_at', v.paid_at, 'proof_token', v.proof_token);
  end if;
  if v.status in ('failed', 'expired', 'needs_review') then
    update public.wallet_payments
       set stripe_error = 'late_completion',
           stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
           status = 'needs_review', updated_at = now()
     where id = v.id;
    return jsonb_build_object('ok', true, 'outcome', 'late_completion', 'payment_id', v.id, 'was', v.status);
  end if;

  perform public.wallet_lock(v.consumer_id, v.place_id);
  update public.wallet_payments
     set status = 'paid', paid_at = v_paid_at, updated_at = now(),
         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
         stripe_error = null
   where id = v.id;

  if v.credit_cents > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
    values (v.consumer_id, v.place_id, 'spend', -v.credit_cents, v.currency, v.id, v.livemode, v_paid_at);
  end if;
  return jsonb_build_object('ok', true, 'outcome', 'paid', 'payment_id', v.id, 'status', 'paid',
    'credit_cents', v.credit_cents, 'card_cents', v.card_cents, 'tip_cents', v.tip_cents,
    'currency', v.currency, 'paid_at', v_paid_at, 'proof_token', v.proof_token);
end $$;


-- contract-drop-ok: #5417
drop trigger if exists wallet_payments_tab_follow on public.wallet_payments;
-- contract-drop-ok: #5417
drop function public.pay_tabs_follow_parts();
-- contract-drop-ok: #5417
drop trigger if exists pay_tabs_grant_cashback on public.pay_tabs;
-- contract-drop-ok: #5417
drop function public.pay_tabs_grant_cashback();
-- contract-drop-ok: #5417
drop function public.pay_guest_begin(uuid, uuid, text, boolean, text, integer, integer, integer, integer, integer, integer, uuid, text, integer, integer, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_claim_confirm(uuid, uuid, text, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_claim_end(uuid, text, uuid, uuid, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_close(uuid, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_code_set(uuid, text, text, interval, timestamptz, uuid);
-- contract-drop-ok: #5417
drop function public.pay_guest_draft_set(text, integer, integer, text, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_finish_release(uuid, text, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_insert_closed(public.guest_pay_attempts, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_lock(uuid);
-- contract-drop-ok: #5417
drop function public.pay_guest_mark_held(uuid, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_mark_review(uuid, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_receive(uuid, uuid, integer, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_reissue_token(uuid, uuid, text, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_guest_sweep_list(timestamptz, integer);
-- contract-drop-ok: #5417
drop function public.guest_pay_phase(public.guest_pay_attempts);
-- contract-drop-ok: #5417
drop function public.pay_scan_place(text, uuid, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_tab_capture_failed(uuid, text);
-- contract-drop-ok: #5417
drop function public.pay_tab_finish_signing(uuid);
-- contract-drop-ok: #5417
drop function public.pay_tab_grant_cashback(uuid, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_tab_guest_end(uuid, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_tab_guest_remint(uuid, uuid, text, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_tab_guest_settle(uuid, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_tab_verify(uuid, uuid, text, integer, timestamptz);
-- contract-drop-ok: #5417
drop function public.pay_tabs_close_guest(timestamptz, integer);
-- contract-drop-ok: #5417
drop function public.wallet_card_held(uuid, timestamptz, interval);

-- The held cards of ended payments: no tab to filter by (the base calls it
-- with p_limit alone, which the new signature answers).
-- contract-drop-ok: unused the name stays: the base calls it with p_limit alone, recreated below
drop function public.wallet_released_holds(uuid, integer);
create function public.wallet_released_holds(p_limit integer default 50)
returns table(id uuid, stripe_payment_intent_id text, stripe_account_id text)
language sql volatile security definer set search_path = public as $$
  select w.id, w.stripe_payment_intent_id, w.stripe_account_id
    from public.wallet_payments w
   where w.held_at is not null and w.hold_cancelled_at is null and w.paid_at is null
     and w.status in ('expired', 'failed') and w.stripe_payment_intent_id is not null
   order by w.updated_at
   limit greatest(p_limit, 0)
$$;
revoke all on function public.wallet_released_holds(integer) from public, anon, authenticated;
grant execute on function public.wallet_released_holds(integer) to service_role;

-- ── The links and the copies ───────────────────────────────────────────────

-- contract-drop-ok: #5417
alter table public.pay_bills drop column attempt_id;
-- contract-drop-ok: #5417
alter table public.wallet_payments drop column tab_id;
-- The shape check names tab_id: it goes first and comes back on bill_id alone.
alter table public.wallet_entries drop constraint wallet_entries_kind_shape_chk;
-- contract-drop-ok: #5417
alter table public.wallet_entries drop column tab_id;
alter table public.wallet_entries add constraint wallet_entries_kind_shape_chk check (
  case kind
    when 'prepay' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'voucher' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'bonus' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'cashback' then amount_cents > 0 and bill_id is not null and purchase_id is null and payment_id is null and gift_id is null
    when 'story' then amount_cents > 0 and bill_id is null and purchase_id is null and payment_id is null and gift_id is null
    when 'spend' then amount_cents < 0 and payment_id is not null and purchase_id is null and gift_id is null
    when 'reversal' then amount_cents < 0 and (purchase_id is not null or payment_id is not null) and gift_id is null
    when 'refund' then amount_cents > 0 and payment_id is not null and purchase_id is null and gift_id is null
    when 'gift_out' then amount_cents < 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'gift_in' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'gift_back' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
    else false
  end);
-- contract-drop-ok: #5417
drop table public.guest_pay_attempts;
-- contract-drop-ok: #5417
drop table public.pay_tabs;
-- contract-drop-ok: #5417
drop view public.pay_guest_codes;

-- ── pay_codes keeps its old index and constraint names no more ─────────────

alter index public.pay_guest_codes_pkey rename to pay_codes_pkey;
alter index public.pay_guest_codes_token_hash_key rename to pay_codes_token_hash_key;
alter index public.pay_guest_codes_prev_token_hash_key rename to pay_codes_prev_token_hash_key;
alter table public.pay_codes rename constraint pay_guest_codes_draft_bill_cents_check to pay_codes_draft_bill_cents_check;
alter table public.pay_codes rename constraint pay_guest_codes_draft_tip_cents_check to pay_codes_draft_tip_cents_check;
alter table public.pay_codes rename constraint pay_guest_codes_draft_step_check to pay_codes_draft_step_check;
alter table public.pay_codes rename constraint pay_guest_codes_token_hash_check to pay_codes_token_hash_check;
alter table public.pay_codes rename constraint pay_guest_codes_prev_token_hash_check to pay_codes_prev_token_hash_check;
alter table public.pay_codes rename constraint pay_guest_codes_place_id_fkey to pay_codes_place_id_fkey;
alter table public.pay_codes rename constraint pay_guest_codes_consumer_id_fkey to pay_codes_consumer_id_fkey;
