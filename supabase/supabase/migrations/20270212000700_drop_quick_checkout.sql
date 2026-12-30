-- MESITA-8147: Quick Checkout is removed (Pato, 2026-12-29: "No va a haber
-- Quick Checkout"). A voucher is bought signed in, at app.mesita.ai
-- (MESITA-8148). This undoes 20270212000500_quick_checkout.sql, which was
-- never switched on.
--
-- Refuses to run if a Quick Checkout purchase exists: then money is owed
-- through a link, and a person must decide.
--
-- Gone
--   wallet_quick_open, wallet_quick_settle, wallet_voucher_claim,
--   voucher_link_state, voucher_link_email_replace/take/mark,
--   internal.voucher_link_email_ok, the table voucher_links,
--   two app_limits rows, wallet_purchases.paid_by / source / claimed_at
-- Patched back in place (pg_get_functiondef, one exact match each)
--   wallet_credit_purchase, wallet_refund_purchase,
--   internal.wallet_entries_append_only, wallet_dispute_hold_close,
--   internal.commerce_refunds_guard: each loses the lines MESITA-8110 added.
--
-- Rollback: apply 20270212000500_quick_checkout.sql's statements again.

do $guard$
begin
  if exists (select 1 from public.wallet_purchases where paid_by = 'quick_checkout')
     or exists (select 1 from public.voucher_links) then
    raise exception 'MESITA-8147: a Quick Checkout purchase exists; nothing is dropped';
  end if;
end
$guard$;

-- ── 1. The five functions go back ──────────────────────────────────────────

do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz)'::regprocedure,
       E'  -- MESITA-8110: a Quick Checkout purchase is credited by its own settle only.\n'
       || E'  if v.paid_by = ''quick_checkout'' and coalesce(current_setting(''mesita.quick_settle'', true), '''') <> ''on'' then\n'
       || E'    return jsonb_build_object(''ok'', false, ''code'', ''quick_settle_only'');\n'
       || E'  end if;\n'
       || E'  perform public.wallet_lock(v.consumer_id, v.place_id);\n',
       E'  perform public.wallet_lock(v.consumer_id, v.place_id);\n'),
      ('public.wallet_refund_purchase(uuid, integer, text)'::regprocedure,
       E'  if v.paid_by = ''quick_checkout'' and v.claimed_at is null then\n'
       || E'    -- MESITA-8110: nobody holds it yet, so there is no balance to read. What\n'
       || E'    -- can go back is this purchase''s own landed credit.\n'
       || E'    select greatest(coalesce(sum(amount_cents), 0), 0)::integer into v_avail\n'
       || E'      from public.wallet_entries where purchase_id = v.id and available_at <= v_read_at;\n'
       || E'  else\n'
       || E'    v_avail := greatest(coalesce(v_avail, 0) - v_bill_held, 0);\n'
       || E'  end if;\n',
       E'  v_avail := greatest(coalesce(v_avail, 0) - v_bill_held, 0);\n'),
      ('internal.wallet_entries_append_only()'::regprocedure,
       E'  -- MESITA-8110: and the claim of a Quick Checkout voucher naming its owner.\n'
       || E'  -- The claim writes the purchase first, so this passes only inside one.\n'
       || E'  if old.consumer_id is null and new.consumer_id is not null\n'
       || E'     and (to_jsonb(new) - ''consumer_id'') = (to_jsonb(old) - ''consumer_id'')\n'
       || E'     and exists (select 1 from public.wallet_purchases p\n'
       || E'                  where p.id = new.purchase_id and p.paid_by = ''quick_checkout''\n'
       || E'                    and p.claimed_at is not null and p.consumer_id = new.consumer_id) then\n'
       || E'    return new;\n'
       || E'  end if;\n'
       || E'  raise exception ''wallet_entries is append-only (MESITA-3097)'';\n',
       E'  raise exception ''wallet_entries is append-only (MESITA-3097)'';\n'),
      ('public.wallet_dispute_hold_close(text, text, text, timestamptz)'::regprocedure,
       E'  -- MESITA-8110: a Quick Checkout voucher nobody took yet keeps the record too,\n'
       || E'  -- or an open that arrives after the claim would hold its credit for good.\n'
       || E'  if v.consumer_id is null and (v.paid_by <> ''quick_checkout'' or v.claimed_at is not null) then\n'
       || E'    return jsonb_build_object(''ok'', true, ''outcome'', ''no_guest'', ''purchase_id'', v.id);\n  end if;\n',
       E'  if v.consumer_id is null then\n    return jsonb_build_object(''ok'', true, ''outcome'', ''no_guest'', ''purchase_id'', v.id);\n  end if;\n'),
      ('internal.commerce_refunds_guard()'::regprocedure,
       E'  -- MESITA-8110: a claimed voucher moves from the refund that names nobody to\n'
       || E'  -- its owner''s. commerce_refunds_whole still holds the total.\n'
       || E'  if coalesce(current_setting(''mesita.voucher_claim'', true), '''') <> ''on''\n'
       || E'     and exists (select 1 from public.commerce_accounts a\n',
       E'  if exists (select 1 from public.commerce_accounts a\n')
    ) as t (f, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.f);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-8147: % no longer reads the known way', r.f;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;

-- ── 2. The functions, the table and the limits go ──────────────────────────

drop function public.wallet_quick_open(jsonb, bigint, text, text, text, text, text, text, integer, integer);
drop function public.wallet_quick_settle(uuid, text, text, timestamptz, timestamptz, integer, text, text, timestamptz, text);
drop function public.wallet_voucher_claim(text, uuid, boolean);
drop function public.voucher_link_state(uuid);
drop function public.voucher_link_email_replace(uuid, text, text, text, text);
drop function public.voucher_link_email_take(uuid, integer);
drop function public.voucher_link_email_mark(uuid, integer, text, text);
drop table public.voucher_links;
drop function internal.voucher_link_email_ok(text);

delete from public.app_limits where key = 'quick_checkout_starts_per_address_hour';
delete from public.app_limits where key = 'voucher_link_claims_per_account_day';

-- ── 3. The purchase loses its three columns ────────────────────────────────

drop index if exists public.wallet_purchases_quick_request_idx;
drop index if exists public.wallet_purchases_quick_unpaid_idx;

alter table public.wallet_purchases
  drop constraint wallet_purchases_quick_shape_check,
  drop constraint wallet_purchases_paid_by_check,
  drop constraint wallet_purchases_source_check;

alter table public.wallet_purchases drop column paid_by;
-- contract-drop-ok: #7807 removed the last reader; the names left in the functions are local variables and wallet_gifts.claimed_at
alter table public.wallet_purchases drop column source;
-- contract-drop-ok: #7807 removed the last reader; the names left in the functions are local variables and wallet_gifts.claimed_at
alter table public.wallet_purchases drop column claimed_at;

comment on column public.wallet_purchases.channel is
  'MESITA-8078: where the purchase was started: null = the phone app, web = a browser. Lead and followers alike. Written by wallet_open_purchase from the lead.';
