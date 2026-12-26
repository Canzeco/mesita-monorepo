-- MESITA-7943: the place capacity lock gets a name, internal.place_capacity_lock.
--
-- The transaction lock that keeps two buys from overselling a place was written
-- out by hand in 22 function bodies; a typo in one copy of the key would
-- silently take another lock. The guest's lock already has its helper,
-- public.wallet_lock, and this one has the same form.
--
-- The helper takes the same key with the same function, so an old body still
-- running and a new one wait on each other. A lock taken inside a nested call
-- is held to commit, as before. A NULL place locks nothing, as before: the key
-- is NULL and pg_advisory_xact_lock is strict.
--
-- Each body below is the live pg_get_functiondef of production, 2026-12-26 UTC,
-- written by a script that changes one line and checks that the diff is that
-- line only, at the same position:
--
--   -  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || <place>::text, 0));
--   +  perform internal.place_capacity_lock(<place>);
--
-- The functions, and <place> in each:
--
--   internal.commerce_account_ensure                                   p_place_id
--   internal.special_give_back                                         v.place_id
--   internal.wallet_entry_link_lines                                   p_entry.place_id
--   public.admin_close_place                                           p_place_id
--   public.admin_reopen_place                                          p_place_id
--   public.commerce_account_debt_sync                                  a.place_id
--   public.commerce_account_open                                       p_place_id
--   public.commerce_account_terminate                                  p_place_id
--   public.commerce_collection_move                                    p_place_id
--   public.commerce_debt_payment_open                                  p_place_id
--   public.commerce_debt_payment_sync                                  a.place_id
--   public.commerce_debt_transfer_record                               p_place_id
--   public.pay_bill_pay                                                b.place_id
--   public.place_close                                                 p_place_id
--   public.place_transfer                                              p_place_id
--   public.place_transfer_owner                                        p_place_id
--   public.special_advance_record                                      p_place_id
--   public.special_advance_set_status                                  v_place
--   public.wallet_bid_accept_open                                      p_place_id
--   public.wallet_claim_gift                                           v.place_id
--   public.wallet_credit_purchase                                      v.place_id
--   public.wallet_open_purchase                                        v_place
--
-- `create or replace` keeps each owner (postgres), ACL and comment. All are
-- security definer and owned by postgres, so the helper needs no grant.
--
-- Rollback: a follow-up migration runs the old definitions kept word for word
-- at the end of this file. The helper can stay.

set lock_timeout = '3s';

create or replace function internal.place_capacity_lock(p_place_id uuid)
returns void
language sql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
  select pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
$function$;

revoke all on function internal.place_capacity_lock(uuid) from public, anon, authenticated, service_role;

comment on function internal.place_capacity_lock(uuid) is
  'MESITA-7943: the one lock on a place''s capacity (key wallet_purchase_cap:<place id>), held to commit. Every function that opens a purchase, pays a bill, moves Commerce debt or closes a place takes it, so two buys on the last room give one success. A NULL place locks nothing. Called by security definer functions only.';

CREATE OR REPLACE FUNCTION internal.commerce_account_ensure(p_place_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_id uuid;
begin
  -- The place's money lock (wallet_open_purchase, admin_close_place): a row
  -- that needs the open account and a termination run one after the other.
  perform internal.place_capacity_lock(p_place_id);
  v_id := internal.commerce_account_open_id(p_place_id);
  if v_id is not null then
    return v_id;
  end if;
  if exists (select 1 from public.commerce_accounts a where a.place_id = p_place_id) then
    raise exception 'commerce_account_terminated: this place''s Commerce account is terminated'
      using errcode = 'check_violation';
  end if;
  insert into public.commerce_accounts (place_id, number) values (p_place_id, 1) returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION internal.special_give_back(p_purchase_id uuid, p_credit_cents bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v public.wallet_purchases;
  a public.special_advances;
  v_give bigint;
begin
  -- The purchase row first (every caller already holds it), then the place's
  -- money lock, then the advance row: the order the buy and the credit take.
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found or v.special_advance_id is null or coalesce(p_credit_cents, 0) <= 0 then
    return 0;
  end if;
  perform internal.place_capacity_lock(v.place_id);
  -- Never more than the credit this purchase sold: a second call gives nothing.
  v_give := least(p_credit_cents, v.amount_cents::bigint + coalesce(v.bonus_cents, 0) - v.given_back_cents);
  if v_give <= 0 then
    return 0;
  end if;
  select * into a from public.special_advances where id = v.special_advance_id for update;
  -- A closed advance takes nothing back, and a missing one has nowhere to
  -- put it: skipped, never an error.
  if not found or a.status = 'closed' then
    return 0;
  end if;
  v_give := least(v_give, a.sold_cents);
  if v_give <= 0 then
    return 0;
  end if;
  update public.special_advances
     set sold_cents = sold_cents - v_give,
         -- A paused advance stays paused: it takes the credit and sells none.
         status = case when status in ('selling', 'sold_out')
                       then internal.special_status_fit(face_cents, sold_cents - v_give, currency) else status end,
         updated_at = now()
   where id = a.id;
  update public.wallet_purchases set given_back_cents = given_back_cents + v_give where id = v.id;
  return v_give;
end;
$function$;

CREATE OR REPLACE FUNCTION internal.wallet_entry_link_lines(p_entry wallet_entries)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_left bigint := abs(p_entry.amount_cents);
  v_take bigint;
  v_special boolean := false;
  r record;
begin
  -- A gift moves credit between two guests; the place owes the same.
  if p_entry.kind in ('gift_out', 'gift_in', 'gift_back') then
    return;
  end if;
  -- MESITA-7123: the lines of the entry's own Commerce account.
  -- One entry at a time per place, and never while a buy reads the limit.
  perform internal.place_capacity_lock(p_entry.place_id);
  if exists (select 1 from public.wallet_entry_lines k where k.entry_id = p_entry.id) then
    return;
  end if;

  -- MESITA-7718: the entry's kind is its purchase's. The ledger kind says
  -- nothing: 'voucher' and 'bonus' are written for every voucher alike.
  if p_entry.purchase_id is not null then
    select internal.voucher_is_special(w.voucher) into v_special
      from public.wallet_purchases w where w.id = p_entry.purchase_id;
    v_special := coalesce(v_special, false);
  end if;

  if p_entry.amount_cents > 0 then
    -- Issuance: the oldest live line of the purchase's kind with room
    -- (MESITA-6751: accepted only). Special credit never draws on a standard
    -- line, nor the reverse; what no line of its kind can hold is a link with
    -- no line.
    for r in
      select l.id,
             l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
        from public.place_credit_lines l
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.kind = case when v_special then 'special' else 'standard' end
         and l.status = 'approved'
         and l.accepted_at is not null
         and l.ended_at is null
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, greatest(r.room_cents, 0));
      if v_take > 0 then
        insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, v_take);
        v_left := v_left - v_take;
      end if;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, v_left);
    end if;
  else
    -- MESITA-7718: a reversal of a Special purchase gives back first to the
    -- special lines its own issuance drew on, each up to what this purchase
    -- still has on it and to what the line still owes (a spend may have
    -- repaid it since). No line goes below zero.
    if v_special and p_entry.kind = 'reversal' then
      for r in
        select l.id, least(own.cents, b.owed_cents) as take_cents
          from (select k.line_id, sum(k.amount_cents) as cents
                  from public.wallet_entry_lines k
                  join public.wallet_entries e on e.id = k.entry_id
                 where e.purchase_id = p_entry.purchase_id and k.line_id is not null
                 group by k.line_id) own
          join public.place_credit_lines l on l.id = own.line_id and l.kind = 'special'
         cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                               from public.wallet_entry_lines k where k.line_id = l.id) b
         where own.cents > 0 and b.owed_cents > 0
         order by l.signed_at, l.id
      loop
        exit when v_left = 0;
        v_take := least(v_left, r.take_cents);
        if v_take > 0 then
          insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take);
          v_left := v_left - v_take;
        end if;
      end loop;
    end if;
    -- Then the oldest line that is owed, ended or not: of either kind for a
    -- spend and for the rest of a Special reversal; standard only for a
    -- reversal of any other purchase, so a standard refund never frees
    -- Special capacity.
    for r in
      select l.id, b.owed_cents
        from public.place_credit_lines l
        cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                              from public.wallet_entry_lines k where k.line_id = l.id) b
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and (l.kind = 'standard' or v_special or p_entry.purchase_id is null)
         and b.owed_cents > 0
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, r.owed_cents);
      -- A Special reversal may have linked this line above already: one link
      -- per entry and line, so the two parts add up.
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take)
      on conflict on constraint wallet_entry_lines_once
        do update set amount_cents = public.wallet_entry_lines.amount_cents + excluded.amount_cents;
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, -v_left);
    end if;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_close_place(p_place_id uuid, p_admin uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_now timestamptz := now();
begin
  if p_place_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;

  -- The purchase lock a voucher buy takes (wallet_open_purchase, and
  -- pay_bill_pay since MESITA-5875) first, in the same order they take it:
  -- a buy that holds it finishes before the close and is then in flight on
  -- the statement. A buy that read the switch before the close may still
  -- open its purchase after it; it too is in flight on the live statement,
  -- so its money is counted. Then the place row (no key update: a purchase row's
  -- foreign key share lock never waits on it). Two closes at once: the
  -- second reads the first's commit and answers already_closed.
  perform internal.place_capacity_lock(p_place_id);
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_place.closed_at is not null then
    return jsonb_build_object('ok', false, 'code', 'already_closed', 'place_id', p_place_id,
                              'closed_at', v_place.closed_at, 'closed_by', v_place.closed_by,
                              'closed_note', v_place.closed_note);
  end if;

  update public.places
     set closed_at = v_now, closed_by = p_admin, closed_note = v_note
   where id = p_place_id;

  -- MESITA-7097: closed_place_stays_hidden pauses it; the guests who said so
  -- are answered.
  update public.reports
     set resolved_at = v_now, resolved_by = p_admin, resolution = 'closed', resolution_note = v_note
   where place_id = p_place_id and category = 'place_closed' and resolved_at is null;

  -- Mesita's two switches, as admin-place-offers-set writes them (the stamp
  -- included). A place always has its settings row (places_children_init);
  -- the insert covers one that does not.
  insert into public.place_settings (place_id, admin_vouchers_off, admin_pay_off,
                                     admin_offers_by, admin_offers_at, admin_offers_note)
  values (p_place_id, true, true, p_admin, v_now, v_note)
  on conflict (place_id) do update
     set admin_vouchers_off = true,
         admin_pay_off = true,
         admin_offers_by = excluded.admin_offers_by,
         admin_offers_at = excluded.admin_offers_at,
         admin_offers_note = excluded.admin_offers_note;

  return jsonb_build_object('ok', true, 'place_id', p_place_id, 'closed_at', v_now, 'closed_by', p_admin,
                            'closed_note', v_note, 'admin_vouchers_off', true, 'admin_pay_off', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_reopen_place(p_place_id uuid, p_admin uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_settings record;
begin
  if p_place_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The locks admin_close_place takes, in its order: a reopen and a close at
  -- once run one after the other.
  perform internal.place_capacity_lock(p_place_id);
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_place.closed_at is null then
    return jsonb_build_object('ok', false, 'code', 'not_closed', 'place_id', p_place_id);
  end if;

  update public.places
     set closed_at = null, closed_by = null, closed_note = null
   where id = p_place_id;

  select s.admin_vouchers_off, s.admin_pay_off into v_settings
    from public.place_settings s where s.place_id = p_place_id;

  return jsonb_build_object('ok', true, 'place_id', p_place_id, 'reopened_at', now(), 'reopened_by', p_admin,
                            'was_closed_at', v_place.closed_at, 'note', v_note,
                            'admin_vouchers_off', coalesce(v_settings.admin_vouchers_off, false),
                            'admin_pay_off', coalesce(v_settings.admin_pay_off, false));
end;
$function$;

CREATE OR REPLACE FUNCTION public.commerce_account_debt_sync(p_commerce_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  a public.commerce_accounts;
  v_sent bigint;
  v_now_owed bigint;
begin
  select * into a from public.commerce_accounts where id = p_commerce_account_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform internal.place_capacity_lock(a.place_id);
  select * into a from public.commerce_accounts where id = p_commerce_account_id for update;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'open');
  end if;
  -- MESITA-7128, MESITA-7131: a refund on its way or paid counts at what was
  -- sent; one whose payout failed or came back follows the guest's credit.
  select coalesce(sum(r.amount_cents), 0) into v_sent
    from public.commerce_refunds r where r.commerce_account_id = a.id and internal.commerce_refund_sent(r.payout_id);
  select v_sent + coalesce(sum(c.amount_cents), 0) into v_now_owed
    from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
   where not exists (select 1 from public.commerce_refunds r
                      where r.commerce_account_id = a.id and internal.commerce_refund_sent(r.payout_id)
                        and r.consumer_id is not distinct from c.consumer_id);

  -- The place has paid: the refunds are what it paid for. A guest whose bank
  -- or Stripe gave money back after that is staff's to look at.
  if a.status in ('clearing', 'settled') then
    if v_now_owed <> a.owed_cents then
      perform public.wallet_note_finding('commerce_late_money', 'commerce_account', a.id,
        jsonb_build_object('place_id', a.place_id, 'currency', a.owed_currency,
                           'owed_cents', a.owed_cents, 'guests_credit_cents', v_now_owed));
    end if;
    return jsonb_build_object('ok', true, 'changed', false, 'status', a.status, 'owed_cents', a.owed_cents);
  end if;

  insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
  select a.id, c.consumer_id, c.amount_cents, a.owed_currency, a.livemode
    from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
  on conflict on constraint commerce_refunds_one_per_guest
     do update set amount_cents = excluded.amount_cents
     where public.commerce_refunds.amount_cents <> excluded.amount_cents
       and not internal.commerce_refund_sent(public.commerce_refunds.payout_id);
  update public.commerce_refunds r set amount_cents = 0
   where r.commerce_account_id = a.id and r.amount_cents > 0 and not internal.commerce_refund_sent(r.payout_id)
     and not exists (select 1 from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
                      where c.consumer_id is not distinct from r.consumer_id);

  if v_now_owed = a.owed_cents then
    return jsonb_build_object('ok', true, 'changed', false, 'status', a.status, 'owed_cents', a.owed_cents);
  end if;
  perform set_config('mesita.commerce_debt_sync', 'on', true);
  update public.commerce_accounts
     set owed_cents = v_now_owed,
         status = case when v_now_owed = 0 then 'settled' else status end,
         settled_at = case when v_now_owed = 0 then now() end
   where id = a.id
  returning * into a;
  perform set_config('mesita.commerce_debt_sync', '', true);
  raise log '[commerce-account] %', jsonb_build_object('commerce_account_id', a.id, 'owed_cents', a.owed_cents, 'status', a.status);
  return jsonb_build_object('ok', true, 'changed', true, 'status', a.status, 'owed_cents', a.owed_cents);
end;
$function$;

CREATE OR REPLACE FUNCTION public.commerce_account_open(p_place_id uuid, p_admin uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_last public.commerce_accounts;
  v_new public.commerce_accounts;
begin
  if p_place_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The order every other door takes them in: the place's verification lock
  -- (a handover, a signature), its money lock (a sale, a close), its row.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  perform internal.place_capacity_lock(p_place_id);
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into v_last from public.commerce_accounts where place_id = p_place_id order by number desc limit 1;
  if not found then
    -- The first one opens by itself when the place connects Stripe.
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if v_last.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'already_open', 'number', v_last.number);
  end if;
  if v_last.status <> 'settled' then
    return jsonb_build_object('ok', false, 'code', 'not_settled', 'number', v_last.number, 'status', v_last.status);
  end if;
  if v_place.closed_at is not null or v_place.status::text = 'archived' then
    return jsonb_build_object('ok', false, 'code', 'place_closed');
  end if;
  if v_place.business_status is distinct from 'OPERATIONAL' then
    return jsonb_build_object('ok', false, 'code', 'not_operating', 'google', v_place.business_status);
  end if;

  insert into public.commerce_accounts (place_id, number, opened_by)
  values (p_place_id, v_last.number + 1, p_admin)
  returning * into v_new;
  -- MESITA-7108's rule, reused: an account no owner stands behind does not
  -- charge, so the owner confirms Stripe again (or connects another) before
  -- the new account sells. The signature and the lines start empty by
  -- themselves: they belonged to the last account. The nil id, not null: a
  -- place with no owner has a null one, which would read as confirmed.
  update public.place_payment_accounts
     set owner_id = '00000000-0000-0000-0000-000000000000' where place_id = p_place_id;
  -- MESITA-7124: the end switched Mesita's two switches off; the new account
  -- starts with them on. What it sells is still the owner's to turn on.
  update public.place_settings
     set admin_vouchers_off = false, admin_pay_off = false,
         admin_offers_by = p_admin, admin_offers_at = now(), admin_offers_note = v_note
   where place_id = p_place_id and (admin_vouchers_off or admin_pay_off);
  raise log '[commerce-account] %', jsonb_build_object('place_id', p_place_id, 'opened', v_new.number, 'by', p_admin);
  return jsonb_build_object('ok', true, 'place_id', p_place_id, 'commerce_account_id', v_new.id,
                            'number', v_new.number, 'opened_at', v_new.opened_at, 'note', v_note);
end;
$function$;

CREATE OR REPLACE FUNCTION public.commerce_account_terminate(p_place_id uuid, p_commerce_account_id uuid, p_expected_cents bigint, p_livemode boolean, p_by uuid, p_role text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_now timestamptz := now();
  v_place public.places%rowtype;
  a public.commerce_accounts;
  v_currency text;
  v_owed bigint;
  v_flight text;
  v_gifts integer := 0;
  v_bids integer := 0;
  v_notices jsonb := '[]'::jsonb;
  r record;
begin
  if p_place_id is null or p_commerce_account_id is null or p_livemode is null or p_by is null
     or p_expected_cents is null or p_role is null or p_role not in ('owner', 'staff') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if length(v_note) > 500 or (p_role = 'staff' and v_note is null) then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;

  -- The order every other door takes its locks in: the place's verification
  -- lock (a handover, a signature); then each gift, the purchase it may pay
  -- back and its sender's wallet; each bid; then the place's money lock (a
  -- sale, a close) and its row.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  perform 1 from public.wallet_gifts g
    where g.commerce_account_id = p_commerce_account_id and g.status = 'open' order by g.id for update;
  perform 1 from public.wallet_purchases p
    where p.commerce_account_id = p_commerce_account_id and p.uncovered_cents > 0 order by p.id for update;
  for r in
    select distinct g.sender_id from public.wallet_gifts g
     where g.commerce_account_id = p_commerce_account_id and g.status = 'open' and g.sender_id is not null
     order by g.sender_id
  loop
    perform public.wallet_lock(r.sender_id, p_place_id);
  end loop;
  perform 1 from public.wallet_bids b
    where b.status in ('live', 'accepting')
      and exists (select 1 from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = p_place_id)
    order by b.id for update;
  perform internal.place_capacity_lock(p_place_id);
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_role = 'owner' and internal.place_owner(p_place_id) is distinct from p_by then
    return jsonb_build_object('ok', false, 'code', 'owner_only');
  end if;
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  -- Ended already: the same answer, and nothing written.
  if a.status <> 'open' then
    return jsonb_build_object('ok', true, 'already', true, 'commerce_account_id', a.id, 'number', a.number,
      'status', a.status, 'owed_cents', a.owed_cents, 'currency', a.owed_currency, 'terminated_at', a.terminated_at,
      'notices', '[]'::jsonb);
  end if;

  v_flight := internal.commerce_account_in_flight(a.id, p_place_id, p_livemode);
  if v_flight is not null then
    return jsonb_build_object('ok', false, 'code', v_flight);
  end if;
  v_currency := lower(v_place.currency);
  select coalesce(sum(c.amount_cents), 0) into v_owed
    from internal.commerce_account_credit(a.id, v_currency, p_livemode) c;
  if v_owed = 0 and not exists (select 1 from public.loyalty_cards_contracts c where c.commerce_account_id = a.id) then
    return jsonb_build_object('ok', false, 'code', 'not_signed');
  end if;
  -- One debt, one currency: credit in another one would be left out of it.
  if exists (select 1 from public.wallet_entries e
              where e.commerce_account_id = a.id and e.livemode = p_livemode and e.currency <> v_currency
              group by e.currency having sum(e.amount_cents) > 0) then
    return jsonb_build_object('ok', false, 'code', 'other_currency');
  end if;
  if v_owed <> p_expected_cents then
    return jsonb_build_object('ok', false, 'code', 'amount_changed', 'owed_cents', v_owed, 'currency', v_currency);
  end if;

  -- Bids: out of every live one; one sent to nobody else ends now, unaccepted,
  -- and its guest hears so (wallet_bids_ended_notice). No card was charged.
  for r in
    select b.id, b.consumer_id from public.wallet_bids b
      join public.wallet_bid_places k on k.bid_id = b.id and k.place_id = p_place_id
     where b.status = 'live' order by b.id
  loop
    v_bids := v_bids + 1;
    if exists (select 1 from public.wallet_bid_places k where k.bid_id = r.id and k.place_id <> p_place_id) then
      delete from public.wallet_bid_places where bid_id = r.id and place_id = p_place_id;
    else
      update public.wallet_bids set status = 'expired', ended_at = v_now, updated_at = v_now where id = r.id;
    end if;
  end loop;

  -- Gift links: back to who sent them. One whose sender no longer exists stays
  -- as it is, unclaimable, and its amount stays in the debt.
  for r in
    select g.id, g.sender_id from public.wallet_gifts g
     where g.commerce_account_id = a.id and g.status = 'open' and g.sender_id is not null order by g.id
  loop
    if public.wallet_take_back_gift(r.id, r.sender_id) ->> 'outcome' is distinct from 'taken_back' then
      raise exception 'commerce_account_terminate: gift % did not come back', r.id;
    end if;
    v_gifts := v_gifts + 1;
  end loop;

  insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
  select a.id, c.consumer_id, c.amount_cents, v_currency, p_livemode
    from internal.commerce_account_credit(a.id, v_currency, p_livemode) c;
  -- The debt is the refunds' own sum, and the sum the person confirmed.
  if (select coalesce(sum(x.amount_cents), 0) from public.commerce_refunds x where x.commerce_account_id = a.id) <> v_owed then
    raise exception 'commerce_account_terminate: the refunds do not sum to %', v_owed;
  end if;

  -- MESITA-7718: its advances close first. The face left is no longer
  -- Mesita's to sell, and the place owes nothing for it.
  with closed as (
    update public.special_advances
       set status = 'closed', closed_reason = 'commerce_account_terminated',
           closed_at = v_now, closed_by = p_by, updated_at = v_now
     where commerce_account_id = a.id and status <> 'closed'
    returning id, greatest(face_cents - sold_cents, 0) as left_cents
  )
  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  select 'update', 'succeeded', p_place_id, (select u.id from auth.users u where u.id = p_by),
         'commerce-account-terminate',
         jsonb_build_object('special_advance_id', c.id, 'action', 'close',
                            'reason', 'commerce_account_terminated', 'remaining_face_cents', c.left_cents)
    from closed c;
  update public.commerce_accounts
     set status = case when v_owed = 0 then 'settled' else 'payment_due' end,
         terminated_at = v_now, terminated_by = p_by, terminated_role = p_role, terminated_note = v_note,
         livemode = p_livemode, owed_cents = v_owed, owed_currency = v_currency,
         settled_at = case when v_owed = 0 then v_now end
   where id = a.id
  returning * into a;

  -- Its signature ends, and the owner's sales switches with it
  -- (loyalty_cards_contracts_end); a request still waiting is withdrawn.
  -- Mesita's two switches go off, so every door that sells, bids or opens a
  -- bill answers what it already answers for a place that is off; they stay
  -- off until staff open the next account.
  update public.loyalty_cards_contracts
     set ended_at = v_now, ended_by = p_by, end_reason = 'commerce_account_terminated'
   where commerce_account_id = a.id and ended_at is null;
  update public.place_credit_lines
     set status = 'withdrawn', decided_by = p_by, decided_at = v_now
   where commerce_account_id = a.id and status = 'pending';
  insert into public.place_settings (place_id, admin_vouchers_off, admin_pay_off,
                                     admin_offers_by, admin_offers_at, admin_offers_note)
  values (p_place_id, true, true, p_by, v_now, 'Commerce account ended')
  on conflict (place_id) do update
     set admin_vouchers_off = true, admin_pay_off = true,
         admin_offers_by = excluded.admin_offers_by,
         admin_offers_at = excluded.admin_offers_at,
         admin_offers_note = excluded.admin_offers_note;

  -- Each guest with a refund, and the place's owner and editors (not whoever
  -- just ended it). A notice never undoes the end.
  begin
    with told as (
      insert into public.consumer_notifications (consumer_id, kind, payload)
      select t.consumer_id, t.kind, jsonb_strip_nulls(jsonb_build_object(
               'key', t.key, 'commerce_account_id', a.id, 'place_id', p_place_id,
               'place_name', nullif(nullif(btrim(v_place.name), ''), '(unnamed)'),
               'place_photo_url', nullif(v_place.photos[1], ''),
               'amount_cents', t.amount_cents, 'currency', upper(v_currency), 'livemode', p_livemode))
        from (select x.consumer_id, 'credit_locked' as kind, x.id::text as key, x.amount_cents
                from public.commerce_refunds x where x.commerce_account_id = a.id
              union all
              select m.consumer_id, 'commerce_ended', a.id::text || ':' || m.consumer_id::text, a.owed_cents
                from public.place_members m
               where m.place_id = p_place_id and m.revoked_at is null and m.role in ('owner', 'editor')
                 and m.consumer_id <> p_by
              union all
              -- MESITA-7130: who signed to answer for it, when there is a debt.
              select g.consumer_id, 'guarantor_debt', a.id::text || ':' || g.consumer_id::text, a.owed_cents
                from internal.commerce_account_guarantor(a.id) g
               where v_owed > 0 and g.consumer_id <> p_by) t
        join public.consumers c on c.id = t.consumer_id and c.deleted_at is null
      returning id, consumer_id, kind, payload
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', told.id, 'consumer_id', told.consumer_id,
                                                 'kind', told.kind, 'payload', told.payload)), '[]'::jsonb)
      into v_notices from told;
    -- MESITA-7130: the notices log of the case file.
    insert into public.commerce_account_notices (commerce_account_id, sent_to, how, sent_on)
    select a.id, case n ->> 'kind' when 'guarantor_debt' then 'guarantor' else 'owner' end, 'in_app', v_now::date
      from jsonb_array_elements(v_notices) n
     where n ->> 'kind' = 'guarantor_debt'
        or (n ->> 'kind' = 'commerce_ended' and (n ->> 'consumer_id')::uuid = internal.place_owner(p_place_id));
  exception when others then
    raise warning 'commerce_account_terminate: notices not written for %: %', a.id, sqlerrm;
    v_notices := '[]'::jsonb;
  end;

  raise log '[commerce-account] %', jsonb_build_object('place_id', p_place_id, 'ended', a.number, 'role', p_role, 'owed_cents', v_owed);
  return jsonb_build_object('ok', true, 'already', false, 'commerce_account_id', a.id, 'number', a.number,
    'status', a.status, 'owed_cents', a.owed_cents, 'currency', a.owed_currency, 'terminated_at', a.terminated_at,
    'guests', (select count(x.consumer_id) from public.commerce_refunds x where x.commerce_account_id = a.id),
    'gifts', v_gifts, 'bids', v_bids, 'notices', v_notices);
end;
$function$;

CREATE OR REPLACE FUNCTION public.commerce_collection_move(p_place_id uuid, p_commerce_account_id uuid, p_action text, p_agency text, p_note text, p_by uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  a public.commerce_accounts;
  v_agency text := nullif(btrim(coalesce(p_agency, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_from text := case p_action when 'send' then 'payment_due' when 'take_back' then 'in_collection' when 'not_recovered' then 'in_collection' end;
  v_to text := case p_action when 'send' then 'in_collection' when 'take_back' then 'payment_due' when 'not_recovered' then 'in_collection' end;
begin
  if not internal.commerce_terminate_on() then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  if p_place_id is null or p_commerce_account_id is null or p_by is null or v_from is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_action = 'send' and (v_agency is null or length(v_agency) > 200) then
    return jsonb_build_object('ok', false, 'code', 'agency_required');
  end if;
  if v_note is null or length(v_note) > 1000 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The place's money lock: a payment that lands at this moment comes first
  -- or after, never in between.
  perform internal.place_capacity_lock(p_place_id);
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status <> v_from then
    return jsonb_build_object('ok', false, 'code', case p_action when 'send' then 'not_payment_due' else 'not_in_collection' end, 'status', a.status);
  end if;
  if p_action = 'not_recovered' then
    if a.not_recovered_at is not null then
      return jsonb_build_object('ok', false, 'code', 'already_not_recovered', 'status', a.status);
    end if;
    -- Money of this debt is with Mesita and staff have not decided about it.
    if exists (select 1 from public.commerce_debt_payments d where d.commerce_account_id = a.id and d.status = 'needs_review') then
      return jsonb_build_object('ok', false, 'code', 'payment_in_review', 'status', a.status);
    end if;
  end if;
  update public.commerce_accounts
     set status = v_to, not_recovered_at = case when p_action = 'not_recovered' then now() end
   where id = a.id;
  insert into public.commerce_collection_events (commerce_account_id, kind, agency, note, by_id, by_email)
  values (a.id, case p_action when 'send' then 'sent' when 'take_back' then 'taken_back' else 'not_recovered' end,
          case when p_action = 'send' then v_agency end, v_note, p_by, (select u.email from auth.users u where u.id = p_by));
  raise log '[commerce-collection] %', jsonb_build_object('commerce_account_id', a.id, 'action', p_action, 'status', v_to, 'by', p_by);
  return jsonb_build_object('ok', true, 'status', v_to);
end;
$function$;

CREATE OR REPLACE FUNCTION public.commerce_debt_payment_open(p_place_id uuid, p_commerce_account_id uuid, p_paid_by text, p_payer_id uuid, p_livemode boolean, p_min_cents bigint DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  a public.commerce_accounts;
  p public.commerce_debt_payments;
  v_quote jsonb;
  v_late bigint;
begin
  if p_place_id is null or p_commerce_account_id is null or p_livemode is null
     or p_paid_by is null or p_paid_by not in ('owner', 'guarantor') or (p_paid_by = 'owner' and p_payer_id is null) then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  perform internal.place_capacity_lock(p_place_id);
  if p_paid_by = 'owner' and internal.place_owner(p_place_id) is distinct from p_payer_id then
    return jsonb_build_object('ok', false, 'code', 'owner_only');
  end if;
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'not_ended');
  end if;
  if a.livemode <> p_livemode then
    return jsonb_build_object('ok', false, 'code', 'other_mode');
  end if;
  -- The debt is what the guests hold now, never what a screen says.
  perform public.commerce_account_debt_sync(a.id);
  select * into a from public.commerce_accounts where id = a.id;
  if a.status not in ('payment_due', 'in_collection') then
    return jsonb_build_object('ok', false, 'code', 'already_paid', 'status', a.status);
  end if;
  if exists (select 1 from public.commerce_debt_payments x where x.commerce_account_id = a.id and x.status = 'needs_review') then
    return jsonb_build_object('ok', false, 'code', 'payment_in_review');
  end if;

  select c.late_cents into v_late from public.commerce_debt_config c where c.currency = a.owed_currency;
  select * into p from public.commerce_debt_payments x
   where x.commerce_account_id = a.id and x.status = 'open' for update;
  if found then
    if p.stripe_checkout_session_id is null then
      -- Its start is between this row and Stripe's answer, or died there.
      if p.created_at > now() - interval '2 minutes' then
        return jsonb_build_object('ok', false, 'code', 'in_progress');
      end if;
      update public.commerce_debt_payments set status = 'expired', updated_at = now() where id = p.id;
    elsif p.paid_by = p_paid_by and p.payer_id is not distinct from p_payer_id and p.debt_cents = a.owed_cents
          and p.late_cents = coalesce(v_late, 0) then
      return jsonb_build_object('ok', true, 'result', 'resume', 'payment', internal.commerce_debt_payment_json(p));
    else
      -- The debt moved, or another person pays: its Checkout ends first.
      return jsonb_build_object('ok', true, 'result', 'replace', 'payment', internal.commerce_debt_payment_json(p));
    end if;
  end if;
  v_quote := internal.commerce_debt_quote(a.owed_cents, a.owed_currency, p_min_cents);
  if (v_quote ->> 'ok') is distinct from 'true' then
    return v_quote;
  end if;

  insert into public.commerce_debt_payments (commerce_account_id, paid_by, payer_id, debt_cents, fee_cents, late_cents, currency, livemode)
  values (a.id, p_paid_by, p_payer_id, a.owed_cents, (v_quote ->> 'fee_cents')::bigint, (v_quote ->> 'late_cents')::bigint,
          a.owed_currency, a.livemode)
  returning * into p;
  raise log '[commerce-debt] %', jsonb_build_object('opened', p.id, 'commerce_account_id', a.id, 'paid_by', p.paid_by,
                                                    'debt_cents', p.debt_cents, 'total_cents', p.total_cents);
  return jsonb_build_object('ok', true, 'result', 'opened', 'payment', internal.commerce_debt_payment_json(p));
end;
$function$;

CREATE OR REPLACE FUNCTION public.commerce_debt_payment_sync(p_payment_id uuid, p_stripe jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  a public.commerce_accounts;
  p public.commerce_debt_payments;
  v_was text;
  v_to text;
  v_why text;
  v_dispute_id text := p_stripe -> 'dispute' ->> 'id';
  v_dispute text := p_stripe -> 'dispute' ->> 'status';
  v_refunded bigint;
  v_bal jsonb := case when jsonb_typeof(p_stripe -> 'balance') = 'object' then p_stripe -> 'balance' end;
  v_drop text;
begin
  select * into p from public.commerce_debt_payments where id = p_payment_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p.paid_by = 'transfer' or p_stripe is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into a from public.commerce_accounts where id = p.commerce_account_id;
  perform internal.place_capacity_lock(a.place_id);
  select * into a from public.commerce_accounts where id = a.id for update;
  select * into p from public.commerce_debt_payments where id = p_payment_id for update;
  v_was := p.status;

  if coalesce((p_stripe ->> 'paid')::boolean, false) is not true then
    if p.status = 'open' then
      update public.commerce_debt_payments
         set status = case when p_stripe ->> 'session' = 'expired' then 'expired' else status end,
             checked_at = now(), updated_at = now()
       where id = p.id returning * into p;
    end if;
    return jsonb_build_object('ok', true, 'changed', p.status <> v_was, 'status', p.status, 'account_status', a.status);
  end if;

  -- Two answers may land out of order. A dispute only moves forward, and
  -- money sent back never comes back.
  if p.stripe_dispute_id is not null and (
       v_dispute_id is null
       or (v_dispute_id = p.stripe_dispute_id
           and array_position(array['watch', 'open'], v_dispute) is not null
           and coalesce(array_position(array['watch', 'open'], p.dispute_status), 3) > array_position(array['watch', 'open'], v_dispute))) then
    v_dispute_id := p.stripe_dispute_id;
    v_dispute := p.dispute_status;
  end if;
  v_refunded := greatest(coalesce((p_stripe ->> 'refunded_cents')::bigint, 0), p.refunded_cents);

  -- All of what was charged went back, whatever was charged.
  if v_refunded > 0 and v_refunded >= coalesce((p_stripe ->> 'amount_cents')::bigint, p.total_cents) then
    v_to := 'refunded';
  elsif v_dispute in ('open', 'lost') then
    v_to := 'disputed';
  elsif (p_stripe ->> 'amount_cents')::bigint is distinct from p.total_cents
        or lower(p_stripe ->> 'currency') is distinct from p.currency
        or (p_stripe ->> 'livemode')::boolean is distinct from p.livemode then
    v_to := 'needs_review';
    v_why := 'amount_mismatch';
  elsif p.status in ('clearing', 'settled') then
    -- Sending back what was paid over the debt leaves the debt whole.
    if v_refunded > p.debt_cents - a.owed_cents then
      v_to := 'needs_review';
      v_why := 'part_refunded';
    else
      v_to := p.status;
    end if;
  else
    -- It comes in now: the debt it must cover is the debt of now.
    perform public.commerce_account_debt_sync(a.id);
    select * into a from public.commerce_accounts where id = a.id;
    v_to := 'needs_review';
    if a.status not in ('payment_due', 'in_collection') then
      v_why := 'not_owed';
    elsif p.debt_cents < a.owed_cents then
      v_why := 'debt_rose';
    elsif v_refunded > p.debt_cents - a.owed_cents then
      v_why := 'part_refunded';
    else
      v_to := 'clearing';
    end if;
  end if;

  if v_to = 'clearing' and v_was not in ('clearing', 'settled') then
    -- Another Checkout of this debt still open has nothing left to pay.
    update public.commerce_debt_payments set status = 'expired', updated_at = now()
     where commerce_account_id = a.id and status = 'open' and id <> p.id
    returning stripe_checkout_session_id into v_drop;
  end if;

  update public.commerce_debt_payments set
    status = v_to,
    review_reason = v_why,
    stripe_checkout_session_id = coalesce(stripe_checkout_session_id, p_stripe ->> 'session_id'),
    stripe_payment_intent_id = coalesce(stripe_payment_intent_id, p_stripe ->> 'payment_intent'),
    stripe_charge_id = coalesce(stripe_charge_id, p_stripe ->> 'charge'),
    stripe_dispute_id = v_dispute_id,
    dispute_status = v_dispute,
    refunded_cents = v_refunded,
    paid_at = coalesce(paid_at, now()),
    settled_at = case when v_to = 'settled' then settled_at end,
    available_on = coalesce((v_bal ->> 'available_on')::timestamptz, available_on),
    settled_currency = coalesce(v_bal ->> 'currency', settled_currency),
    settled_cents = coalesce((v_bal ->> 'amount_cents')::bigint, settled_cents),
    stripe_fee_cents = coalesce((v_bal ->> 'fee_cents')::bigint, stripe_fee_cents),
    settled_rate = coalesce((v_bal ->> 'rate')::numeric, settled_rate),
    checked_at = now(),
    updated_at = now()
  where id = p.id returning * into p;

  if v_to = 'clearing' and v_was not in ('clearing', 'settled') then
    update public.commerce_accounts set status = 'clearing' where id = a.id returning * into a;
    if p.debt_cents > a.owed_cents then
      perform public.wallet_note_finding('commerce_debt_overpaid', 'commerce_debt_payment', p.id,
        jsonb_build_object('place_id', a.place_id, 'currency', p.currency, 'paid_cents', p.debt_cents, 'owed_cents', a.owed_cents));
    end if;
  elsif v_was in ('clearing', 'settled') and v_to not in ('clearing', 'settled') then
    update public.commerce_accounts set status = 'payment_due', settled_at = null where id = a.id;
    perform public.commerce_account_debt_sync(a.id);
    select * into a from public.commerce_accounts where id = a.id;
  end if;
  if v_to = 'needs_review' then
    perform public.wallet_note_finding('commerce_debt_review', 'commerce_debt_payment', p.id,
      jsonb_build_object('place_id', a.place_id, 'why', v_why, 'currency', p.currency, 'paid_cents', p.total_cents, 'owed_cents', a.owed_cents));
  elsif v_to = 'disputed' and v_was <> 'disputed' then
    perform public.wallet_note_finding('commerce_debt_disputed', 'commerce_debt_payment', p.id,
      jsonb_build_object('place_id', a.place_id, 'currency', p.currency, 'paid_cents', p.total_cents));
  end if;

  -- Settled only when Stripe says the money is available now.
  if v_to = 'clearing' and coalesce((v_bal ->> 'available')::boolean, false) then
    update public.commerce_debt_payments set status = 'settled', settled_at = now() where id = p.id returning * into p;
    update public.commerce_accounts set status = 'settled', settled_at = now() where id = a.id returning * into a;
  end if;

  if p.status <> v_was then
    raise log '[commerce-debt] %', jsonb_build_object('payment', p.id, 'commerce_account_id', a.id, 'from', v_was,
                                                      'to', p.status, 'why', p.review_reason, 'account', a.status);
  end if;
  return jsonb_build_object('ok', true, 'changed', p.status <> v_was, 'status', p.status, 'review_reason', p.review_reason,
                            'account_status', a.status, 'available_on', p.available_on, 'drop_session', v_drop);
end;
$function$;

CREATE OR REPLACE FUNCTION public.commerce_debt_transfer_record(p_place_id uuid, p_commerce_account_id uuid, p_amount_cents bigint, p_reference text, p_note text, p_livemode boolean, p_by uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  a public.commerce_accounts;
  p public.commerce_debt_payments;
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_late bigint;
begin
  if p_place_id is null or p_commerce_account_id is null or p_amount_cents is null or p_livemode is null or p_by is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_reference is null or length(v_reference) > 200 then
    return jsonb_build_object('ok', false, 'code', 'reference_required');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  perform internal.place_capacity_lock(p_place_id);
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'not_ended');
  end if;
  if a.livemode <> p_livemode then
    return jsonb_build_object('ok', false, 'code', 'other_mode');
  end if;
  perform public.commerce_account_debt_sync(a.id);
  select * into a from public.commerce_accounts where id = a.id;
  if a.status not in ('payment_due', 'in_collection') then
    select * into p from public.commerce_debt_payments x
     where x.commerce_account_id = a.id and x.status = 'settled' and x.paid_by = 'transfer' and x.reference = v_reference;
    if found then
      return jsonb_build_object('ok', true, 'already', true, 'status', a.status, 'payment', internal.commerce_debt_payment_json(p));
    end if;
    return jsonb_build_object('ok', false, 'code', 'already_paid', 'status', a.status);
  end if;
  select * into p from public.commerce_debt_payments x
   where x.commerce_account_id = a.id and x.status in ('open', 'needs_review')
   order by (x.status = 'needs_review') desc limit 1;
  if found then
    return jsonb_build_object('ok', false, 'code', case p.status when 'open' then 'payment_open' else 'payment_in_review' end,
                              'payment', internal.commerce_debt_payment_json(p));
  end if;
  select c.late_cents into v_late from public.commerce_debt_config c where c.currency = a.owed_currency;
  v_late := coalesce(v_late, 0);
  if p_amount_cents <> a.owed_cents + v_late then
    return jsonb_build_object('ok', false, 'code', 'amount_mismatch', 'owed_cents', a.owed_cents + v_late, 'currency', a.owed_currency);
  end if;

  insert into public.commerce_debt_payments (commerce_account_id, paid_by, recorded_by, debt_cents, fee_cents, late_cents,
                                             currency, livemode, status, note, reference, paid_at, settled_at)
  values (a.id, 'transfer', p_by, a.owed_cents, 0, v_late, a.owed_currency, a.livemode, 'settled', v_note, v_reference, now(), now())
  returning * into p;
  -- A person saw the money: it clears and settles in one step.
  update public.commerce_accounts set status = 'clearing' where id = a.id;
  update public.commerce_accounts set status = 'settled', settled_at = now() where id = a.id returning * into a;
  raise log '[commerce-debt] %', jsonb_build_object('transfer', p.id, 'commerce_account_id', a.id, 'debt_cents', p.debt_cents, 'by', p_by);
  return jsonb_build_object('ok', true, 'already', false, 'status', a.status, 'payment', internal.commerce_debt_payment_json(p));
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_bill_pay(p_bill_id uuid, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  b public.pay_bills;
  w public.wallet_payments;
  v_earn integer;
  v_line text;
  v_bps integer;
  r record;
  v_amount integer;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  perform public.wallet_lock(b.consumer_id, b.place_id);
  -- MESITA-5875: the place's buy lock, the one wallet_open_purchase's
  -- first-timer check reads under: a Welcome open waits for this bill, or
  -- this bill for it.
  perform internal.place_capacity_lock(b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status = 'paid' then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
  end if;
  if b.status <> 'accepted' or b.tender is null then
    return jsonb_build_object('ok', false, 'code', 'released', 'end_reason', b.end_reason);
  end if;
  -- MESITA-6653: a card bill closes only through pay_bill_card_paid, which
  -- marks its card row paid first. Every other door (the waiter's Receive,
  -- an accept) gets card_pending.
  if b.tender = 'card' and not exists (
       select 1 from public.wallet_payments x where x.bill_id = b.id and x.part = 'card' and x.paid_at is not null) then
    return jsonb_build_object('ok', false, 'code', 'card_pending');
  end if;

  -- A card bill's row is already paid (pay_bill_card_paid); a failed card
  -- row of an earlier version is never the one to pay.
  if b.tender is distinct from 'card' then
    select * into w from public.wallet_payments
     where bill_id = b.id order by created_at desc limit 1 for update;
    if found and w.paid_at is null then
      if w.status not in ('opening', 'open') then
        return jsonb_build_object('ok', false, 'code', 'released');
      end if;
      update public.wallet_payments set status = 'paid', paid_at = p_now, updated_at = now() where id = w.id;
      if w.credit_cents > 0 then
        insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
        values (w.consumer_id, w.place_id, 'spend', -w.credit_cents, w.currency, w.id, w.livemode, p_now);
      end if;
    end if;
  end if;

  update public.pay_bills
     set status = 'paid', paid_at = p_now, charging_at = coalesce(charging_at, p_now), updated_at = p_now
   where id = b.id;

  -- The cashback (was the pay_tabs_grant_cashback trigger). MESITA-6653: the
  -- card part earns it as the cash part does (what was not credit, tip out).
  begin
    v_earn := case b.tender
      when 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents
      when 'card' then coalesce(b.card_cents, 0) - b.tip_cents
      else 0 end;
    if v_earn > 0 and b.consumer_id is not null
       and (b.cashback_bps is not null
            or exists (select 1 from public.place_settings s where s.place_id = b.place_id and s.loyalty_cards))
       and not exists (select 1 from public.wallet_entries e where e.bill_id = b.id and e.kind = 'cashback') then
      v_line := case when b.cashback_bps is not null then coalesce(b.cashback_line, 'returning') else 'returning' end;
      select * into r from public.place_cashback_rates(b.place_id);
      v_bps := coalesce(b.cashback_bps, case v_line when 'returning' then r.returning_bps else 0 end);
      v_amount := least((v_earn::bigint * coalesce(v_bps, 0) / 10000)::integer, public.visit_cashback_cap_cents());
      if v_amount > 0 then
        insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, bill_id, livemode, available_at, reason)
        values (b.consumer_id, b.place_id, 'cashback', v_amount, lower(b.currency), b.id, b.livemode,
                p_now + interval '1 hour', v_line);
      end if;
    end if;
  exception when others then
    raise warning 'pay_bill_pay cashback (%): %', b.id, sqlerrm;
  end;

  -- MESITA-5809: the guest is told, once per bill, whichever path paid it. A
  -- courtesy row never undoes the payment: a failure is a warning, and the
  -- bill stays paid.
  begin
    perform public.pay_bill_notify_paid(b.id);
  exception when others then
    raise warning 'pay_bill_pay: bill_paid not written for %: %', b.id, sqlerrm;
  end;

  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'paid', 'tender', b.tender);
  return jsonb_build_object('ok', true, 'outcome', 'closed', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
end $function$;

CREATE OR REPLACE FUNCTION public.place_close(p_place_id uuid, p_owner uuid, p_action text, p_livemode boolean, p_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_state jsonb;
  v_owed bigint;
  v_currency text;
  v_status text;
  r record;
begin
  if p_action is null or p_action not in ('close', 'cancel') or p_livemode is null then
    raise exception 'place_close: bad call (%)', p_action;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  if p_owner is null or internal.place_owner(p_place_id) is distinct from p_owner then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_action = 'cancel' then
    update public.place_handovers set closing_at = null where place_id = p_place_id and move_to_email is not null;
    delete from public.place_handovers where place_id = p_place_id and move_to_email is null;
    return jsonb_build_object('ok', true, 'code', 'open');
  end if;

  -- Bids, then the sale lock: the order commerce_account_terminate takes, so
  -- no sale lands between the amount read here and the close.
  perform 1 from public.wallet_bids b
    where b.status in ('live', 'accepting')
      and exists (select 1 from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = p_place_id)
    order by b.id for update;
  perform internal.place_capacity_lock(p_place_id);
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
  -- Null for a place that never had a Commerce account.
  v_status := v_state ->> 'status';
  v_owed := case when coalesce(v_status, 'settled') = 'settled' then 0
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
  -- Commerce first (MESITA-7658): the place stays while its Commerce account
  -- is open and signed, owes, has money in flight, or ended and is not settled.
  if v_owed > 0 or v_state ->> 'in_flight' is not null
     or v_status in ('payment_due', 'in_collection', 'clearing')
     or (v_status = 'open' and coalesce((v_state ->> 'signed')::boolean, false)) then
    insert into public.place_handovers (place_id, owner_id, closing_at)
    values (p_place_id, p_owner, now())
    on conflict (place_id) do update
      set closing_at = coalesce(public.place_handovers.closing_at, now()), move_to_email = null, move_at = null;
    return jsonb_build_object('ok', true, 'code', 'closing', 'owed_cents', v_owed, 'currency', v_currency,
                              'commerce', coalesce(v_status, 'open'));
  end if;

  perform internal.place_asks_end(p_place_id);
  -- The trigger place_members_handover ends the place's handover with its owner.
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null;
  return jsonb_build_object('ok', true, 'code', 'removed');
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_transfer(p_place_id uuid, p_action text, p_actor uuid, p_email text, p_by text, p_livemode boolean, p_owed_cents bigint, p_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_email text := lower(btrim(p_email));
  v_owner uuid;
  v_to text;
  v_at timestamptz;
  v_closing timestamptz;
  v_seat uuid;
  v_credit jsonb;
  v_owed bigint;
  v_currency text;
  v_since timestamptz;
  v_offers integer;
  v_before uuid[];
  v_ended uuid[];
  v_last public.place_owner_changes;
begin
  if p_action is null or p_action not in ('offer', 'cancel', 'accept', 'decline') or p_livemode is null then
    raise exception 'place_transfer: bad call (%)', p_action;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  v_owner := internal.place_owner(p_place_id);
  select h.move_to_email, h.move_at, h.closing_at into v_to, v_at, v_closing
    from public.place_handovers h where h.place_id = p_place_id and h.owner_id = v_owner;
  if v_owner is null or (p_action in ('offer', 'cancel') and v_owner <> p_actor) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if p_action = 'offer' then
    if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      return jsonb_build_object('ok', false, 'code', 'bad_email');
    end if;
    if exists (select 1 from auth.users u where u.id = v_owner and lower(u.email) = v_email) then
      return jsonb_build_object('ok', false, 'code', 'yourself');
    end if;
    if v_closing is not null then
      return jsonb_build_object('ok', false, 'code', 'closing');
    end if;
    v_credit := internal.place_guest_credit(p_place_id, p_livemode);
    if (v_credit ->> 'owed_cents')::bigint > 0 or v_credit ->> 'in_flight' is not null
       or coalesce(v_credit ->> 'status', '') in ('payment_due', 'in_collection', 'clearing') then
      return jsonb_build_object('ok', false, 'code', 'credit',
                                'owed_cents', (v_credit ->> 'owed_cents')::bigint, 'currency', v_credit ->> 'currency');
    end if;
    -- At most ten offers of one owner's places in 24 hours; two offers of
    -- one owner wait on each other here.
    insert into public.place_transfer_counts (owner_id) values (v_owner) on conflict (owner_id) do nothing;
    select since, offers into v_since, v_offers from public.place_transfer_counts where owner_id = v_owner for update;
    if v_since <= now() - interval '24 hours' then
      v_since := now();
      v_offers := 0;
    end if;
    if v_offers >= 10 then
      return jsonb_build_object('ok', false, 'code', 'too_many');
    end if;
    update public.place_transfer_counts set since = v_since, offers = v_offers + 1 where owner_id = v_owner;
    insert into public.place_handovers (place_id, owner_id, move_to_email, move_at)
    values (p_place_id, v_owner, v_email, now())
    on conflict (place_id) do update set owner_id = excluded.owner_id, move_to_email = excluded.move_to_email, move_at = excluded.move_at;
    return jsonb_build_object('ok', true, 'code', 'ok');
  end if;
  if p_action = 'cancel' then
    delete from public.place_handovers where place_id = p_place_id and closing_at is null;
    return jsonb_build_object('ok', true, 'code', 'ok', 'to', v_to);
  end if;

  -- The answer did not arrive and they press Accept again: it is theirs.
  if p_action = 'accept' and p_actor = v_owner then
    select * into v_last from public.place_owner_changes
     where place_id = p_place_id order by created_at desc, id desc limit 1;
    if found and v_last.to_owner = p_actor and v_last.via = 'move' then
      return jsonb_build_object('ok', true, 'code', 'ok', 'already', true, 'from', v_last.from_owner, 'to', p_actor,
                                'owed_cents', v_last.owed_cents, 'currency', v_last.currency, 'ended', '[]'::jsonb);
    end if;
  end if;
  if v_to is null or v_to is distinct from v_email or p_actor = v_owner or v_closing is not null then
    return jsonb_build_object('ok', false, 'code', 'no_offer');
  end if;
  if v_at <= now() - interval '30 days' then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if p_action = 'decline' then
    delete from public.place_handovers where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner);
  end if;

  if v_at > now() - interval '24 hours' then
    return jsonb_build_object('ok', false, 'code', 'too_soon', 'opens_at', v_at + interval '24 hours');
  end if;
  if not exists (select 1 from public.consumers where id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- The sale lock: no credit is sold between the amount read here and the
  -- change of owner (place_close takes it the same way).
  perform internal.place_capacity_lock(p_place_id);
  v_credit := internal.place_guest_credit(p_place_id, p_livemode);
  if v_credit ->> 'in_flight' is not null then
    return jsonb_build_object('ok', false, 'code', 'in_flight');
  end if;
  if (v_credit ->> 'account')::boolean then
    v_owed := (v_credit ->> 'owed_cents')::bigint;
    v_currency := v_credit ->> 'currency';
  end if;
  if p_owed_cents is not null
     and (coalesce(v_owed, 0) > p_owed_cents
          or (coalesce(v_owed, 0) > 0 and lower(coalesce(p_currency, '')) is distinct from v_currency)) then
    return jsonb_build_object('ok', false, 'code', 'changed', 'owed_cents', coalesce(v_owed, 0), 'currency', v_currency);
  end if;

  perform internal.place_asks_end(p_place_id);
  select id into v_seat from public.place_members
   where place_id = p_place_id and consumer_id = p_actor and revoked_at is null;
  select coalesce(array_agg(m.consumer_id order by m.consumer_id), '{}') into v_before from public.place_members m
   where m.place_id = p_place_id and m.revoked_at is null and m.expires_at > now()
     and m.consumer_id <> p_actor and m.consumer_id <> v_owner;
  -- The old owner first: a place has one owner seat (place_members_one_owner).
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null and consumer_id <> p_actor;
  if v_seat is not null then
    update public.place_members set role = 'owner', expires_at = 'infinity'::timestamptz, updated_at = now()
     where id = v_seat;
  else
    insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
    values (p_place_id, p_actor, 'invite', 'infinity'::timestamptz, 'owner', 'Transferred by its owner');
  end if;
  v_ended := v_before;
  insert into public.place_owner_changes (place_id, from_owner, to_owner, via, owed_cents, currency, livemode, actor_id)
  values (p_place_id, v_owner, p_actor, 'move', v_owed, case when v_owed is null then null else v_currency end, p_livemode, p_actor);
  return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner, 'to', p_actor,
                            'owed_cents', v_owed, 'currency', case when v_owed is null then null else v_currency end,
                            'ended', to_jsonb(v_ended));
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_transfer_owner(p_place_id uuid, p_to_manager_id uuid, p_actor uuid, p_by text, p_livemode boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_owner uuid;
  v_to uuid;
  v_role text;
  v_credit jsonb;
  v_owed bigint;
  v_currency text;
  v_before uuid[];
  v_ended uuid[];
  v_last public.place_owner_changes;
begin
  if p_actor is null or p_livemode is null then
    raise exception 'place_transfer_owner: bad call';
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  select consumer_id, role into v_to, v_role from public.place_members
   where id = p_to_manager_id and place_id = p_place_id and revoked_at is null and expires_at > now();
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_an_editor');
  end if;
  -- The answer did not arrive and staff press it again.
  if v_role = 'owner' then
    select * into v_last from public.place_owner_changes
     where place_id = p_place_id order by created_at desc, id desc limit 1;
    if found and v_last.to_owner = v_to and v_last.via = 'staff' then
      return jsonb_build_object('ok', true, 'code', 'ok', 'already', true, 'from', v_last.from_owner, 'to', v_to,
                                'owed_cents', v_last.owed_cents, 'currency', v_last.currency, 'ended', '[]'::jsonb);
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_an_editor');
  end if;

  -- The sale lock, as a move takes it: no credit is sold
  -- between the amount read here and the change of owner.
  perform internal.place_capacity_lock(p_place_id);
  v_credit := internal.place_guest_credit(p_place_id, p_livemode);
  if v_credit ->> 'in_flight' is not null then
    return jsonb_build_object('ok', false, 'code', 'in_flight');
  end if;
  if (v_credit ->> 'account')::boolean then
    v_owed := (v_credit ->> 'owed_cents')::bigint;
    v_currency := v_credit ->> 'currency';
  end if;

  v_owner := internal.place_owner(p_place_id);
  perform internal.place_asks_end(p_place_id);
  select coalesce(array_agg(m.consumer_id order by m.consumer_id), '{}') into v_before from public.place_members m
   where m.place_id = p_place_id and m.revoked_at is null and m.expires_at > now()
     and m.consumer_id <> v_to and m.consumer_id is distinct from v_owner;
  -- The old owner first: a place has one owner seat (place_members_one_owner).
  -- A pending offer and a Closing go with the old row.
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null and id <> p_to_manager_id;
  update public.place_members set role = 'owner', expires_at = 'infinity'::timestamptz, updated_at = now()
   where id = p_to_manager_id;
  v_ended := v_before;
  insert into public.place_owner_changes (place_id, from_owner, to_owner, via, owed_cents, currency, livemode, actor_id)
  values (p_place_id, v_owner, v_to, 'staff', v_owed, v_currency, p_livemode, p_actor);
  return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner, 'to', v_to,
                            'owed_cents', v_owed, 'currency', v_currency, 'ended', to_jsonb(v_ended));
end;
$function$;

CREATE OR REPLACE FUNCTION public.special_advance_record(p_place_id uuid, p_livemode boolean, p_paid_cents bigint, p_face_cents bigint, p_paid_reference text, p_admin uuid, p_payee_stripe_account_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_reference text := nullif(btrim(coalesce(p_paid_reference, '')), '');
  v_payee text := nullif(btrim(coalesce(p_payee_stripe_account_id, '')), '');
  v_face bigint := coalesce(p_face_cents, p_paid_cents * 2);
  v_currency text;
  v_account uuid;
  v_limit bigint;
  v_total_limit bigint;
  v_outstanding bigint;
  v_line_currency text;
  v_dup uuid;
  v_max bigint;
  u record;
  y record;
  v_id uuid;
begin
  if p_place_id is null or p_livemode is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_paid_cents is null or p_paid_cents <= 0 or p_paid_cents > 100000000000
     or v_face < p_paid_cents or v_face > 100000000000 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  if v_reference is null or length(v_reference) > 200 then
    return jsonb_build_object('ok', false, 'code', 'reference_required');
  end if;
  -- Who was paid is said by the admin who read it, never assumed here.
  if v_payee is null then
    return jsonb_build_object('ok', false, 'code', 'payee_required');
  end if;
  select lower(currency) into v_currency from public.places where id = p_place_id;
  if v_currency is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- The place's money lock: no sale and no other advance moves the sums below.
  perform internal.place_capacity_lock(p_place_id);
  v_account := internal.commerce_account_open_id(p_place_id);
  if v_account is null then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  -- One payee: the place's own Stripe account in this mode, confirmed by its
  -- owner, and the one the admin read.
  select * into y from internal.special_payee(p_place_id, p_livemode);
  if y.stop is not null then
    return jsonb_build_object('ok', false, 'code', y.stop);
  end if;
  if y.stripe_account_id <> v_payee then
    return jsonb_build_object('ok', false, 'code', 'payee_mismatch', 'payee_stripe_account_id', y.stripe_account_id);
  end if;
  -- The mode is the special line's: an advance exists only under a live
  -- special line of that mode, in the place's currency.
  v_limit := coalesce(public.place_special_limit(p_place_id, p_livemode), 0);
  if v_limit <= 0 then
    select l.currency into v_line_currency
      from public.place_credit_lines l
     where l.commerce_account_id = v_account and l.livemode = p_livemode and l.kind = 'special'
       and l.status = 'approved' and l.accepted_at is not null and l.ended_at is null
       and l.currency <> v_currency
     order by l.signed_at, l.id
     limit 1;
    if v_line_currency is not null then
      return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                'line_currency', v_line_currency, 'place_currency', v_currency);
    end if;
    return jsonb_build_object('ok', false, 'code', 'no_special_line');
  end if;
  select a.id into v_dup from public.special_advances a
   where a.place_id = p_place_id and a.livemode = p_livemode and a.paid_reference = v_reference;
  if v_dup is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate_reference', 'advance_id', v_dup);
  end if;
  -- What the Special capacity already carries, plus this face, never passes
  -- the live special limit; and everything the place owes plus this face
  -- never passes the two limits together (the summed check).
  select * into u from internal.special_use(v_account, v_currency, p_livemode);
  v_total_limit := coalesce(public.place_credit_limit(p_place_id, p_livemode), 0) + v_limit;
  v_outstanding := public.wallet_place_outstanding(p_place_id, v_currency, p_livemode);
  v_max := greatest(least(v_limit - u.linked_owed_cents - u.in_flight_cents - u.open_face_cents,
                          v_total_limit - v_outstanding), 0);
  if v_face > v_max then
    return jsonb_build_object('ok', false, 'code', 'special_limit_exceeded',
      'limit_cents', v_limit, 'linked_owed_cents', u.linked_owed_cents, 'in_flight_cents', u.in_flight_cents,
      'open_face_cents', u.open_face_cents, 'requested_face_cents', v_face, 'max_face_cents', v_max,
      'outstanding_cents', v_outstanding, 'total_limit_cents', v_total_limit);
  end if;
  begin
    -- created_at is the clock's, not the transaction's: "the oldest advance"
    -- is the one recorded first, even for two recorded in one transaction.
    -- payee_owner_id is the trigger's: it reads the account again.
    insert into public.special_advances (place_id, commerce_account_id, livemode, paid_cents, face_cents, currency,
                                         paid_reference, status, created_by, created_at, payee_stripe_account_id)
    values (p_place_id, v_account, p_livemode, p_paid_cents, v_face, v_currency, v_reference,
            internal.special_status_fit(v_face, 0, v_currency), p_admin, clock_timestamp(), v_payee)
    returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate_reference');
  end;
  -- The audit row names the advance, its amounts and its payee, never the reference.
  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('create', 'succeeded', p_place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-advance-record',
    jsonb_build_object('special_advance_id', v_id, 'action', 'record', 'livemode', p_livemode,
                       'paid_cents', p_paid_cents, 'face_cents', v_face, 'currency', v_currency,
                       'payee_stripe_account_id', v_payee));
  return jsonb_build_object('ok', true, 'advance_id', v_id, 'place_id', p_place_id, 'livemode', p_livemode,
    'paid_cents', p_paid_cents, 'face_cents', v_face, 'currency', v_currency,
    'payee_stripe_account_id', v_payee,
    'status', (select a.status from public.special_advances a where a.id = v_id),
    'limit_cents', v_limit, 'max_face_cents', v_max - v_face);
end;
$function$;

CREATE OR REPLACE FUNCTION public.special_advance_set_status(p_advance_id uuid, p_action text, p_reason text, p_admin uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_place uuid;
  a public.special_advances;
  v_status text;
begin
  if p_advance_id is null or p_admin is null or p_action is null or p_action not in ('pause', 'resume', 'close') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_action = 'close' and v_reason is null then
    return jsonb_build_object('ok', false, 'code', 'reason_required');
  end if;
  select x.place_id into v_place from public.special_advances x where x.id = p_advance_id;
  if v_place is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- The place's money lock, then the advance row: the order a sale takes.
  perform internal.place_capacity_lock(v_place);
  select * into a from public.special_advances where id = p_advance_id for update;
  if a.status = 'closed' then
    if p_action = 'close' then
      return jsonb_build_object('ok', true, 'already', true, 'advance_id', a.id, 'status', a.status,
                                'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
    end if;
    return jsonb_build_object('ok', false, 'code', 'advance_closed');
  end if;
  if p_action = 'pause' then
    if a.status = 'paused' then
      return jsonb_build_object('ok', true, 'already', true, 'advance_id', a.id, 'status', a.status,
                                'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
    end if;
    v_status := 'paused';
  elsif p_action = 'resume' then
    if a.status <> 'paused' then
      return jsonb_build_object('ok', false, 'code', 'not_paused', 'status', a.status);
    end if;
    v_status := internal.special_status_fit(a.face_cents, a.sold_cents, a.currency);
  else
    v_status := 'closed';
  end if;
  -- A purchase still being paid keeps its credit: closing or pausing moves no
  -- sold_cents. If it is paid, the credit stands; if it fails, a paused
  -- advance takes it back and a closed one does not.
  update public.special_advances
     set status = v_status,
         closed_reason = case when v_status = 'closed' then v_reason end,
         closed_at = case when v_status = 'closed' then now() end,
         closed_by = case when v_status = 'closed' then p_admin end,
         updated_at = now()
   where id = a.id;
  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('update', 'succeeded', a.place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-advance-status',
    jsonb_build_object('special_advance_id', a.id, 'action', p_action, 'status_before', a.status, 'status_after', v_status,
                       'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0), 'reason', v_reason));
  return jsonb_build_object('ok', true, 'already', false, 'advance_id', a.id, 'place_id', a.place_id, 'status', v_status,
                            'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
end;
$function$;

CREATE OR REPLACE FUNCTION public.wallet_bid_accept_open(p_bid_id uuid, p_place_id uuid, p_stripe_account_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v public.wallet_bids;
  v_now timestamptz := now();
  v_bps integer;
  v_bonus integer;
  v_fee integer;
  v_open jsonb;
  v_purchase uuid;
  v_request uuid;
  v_answer text;
  v_sent boolean;
begin
  if p_stripe_account_id is null or p_stripe_account_id !~ '^acct_' then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  select * into v from public.wallet_bids where id = p_bid_id for update;
  if found then
    select true, bp.answer into v_sent, v_answer
      from public.wallet_bid_places bp where bp.bid_id = p_bid_id and bp.place_id = p_place_id;
  end if;
  if not coalesce(v_sent, false) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status in ('accepting', 'accepted') then
    if v.accepted_place_id = p_place_id then
      return jsonb_build_object('ok', true, 'replay', true, 'status', v.status, 'purchase_id', v.purchase_id,
                                'bonus_bps', v.accepted_bonus_bps, 'bonus_cents', v.bonus_cents,
                                'amount_cents', v.amount_cents, 'currency', v.currency, 'consumer_id', v.consumer_id,
                                'card_pm_id', v.card_pm_id, 'livemode', v.livemode);
    end if;
    return jsonb_build_object('ok', false, 'code', 'taken');
  end if;
  if v.status = 'live' and v.expires_at <= v_now then
    update public.wallet_bids set status = 'expired', ended_at = v_now, updated_at = v_now where id = v.id;
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if v.status <> 'live' then
    return jsonb_build_object('ok', false, 'code', v.status);
  end if;
  -- MESITA-7662: Not now is final for this bid, and so is a card the bank
  -- refused at this place: the same card is not charged here twice.
  if v_answer = 'not_now' then
    return jsonb_build_object('ok', false, 'code', 'passed');
  end if;
  if v_answer = 'card_declined' then
    return jsonb_build_object('ok', false, 'code', 'card_declined');
  end if;
  if v.consumer_id is null then
    return jsonb_build_object('ok', false, 'code', 'cancelled');
  end if;
  -- MESITA-6773: bids are on in pesos and dollars only, and the place takes
  -- the bid's own currency.
  if v.currency not in ('mxn', 'usd')
     or not exists (select 1 from public.places where id = p_place_id and status = 'active' and lower(currency) = v.currency) then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch');
  end if;
  -- MESITA-6588: the place's closure and voucher switches, read under the
  -- bid's lock before any purchase opens: a closed place, one whose vouchers
  -- Mesita stopped, or one whose owner switched card payments off cannot
  -- accept (no guest card is charged for credit there). The place's purchase
  -- lock first, the one admin_close_place takes before it writes closed_at
  -- (wallet_open_purchase takes it again below; it is re-entrant): a close in
  -- flight commits before this read, so the read sees it.
  perform internal.place_capacity_lock(p_place_id);
  if not exists (
    select 1 from public.places p
      left join public.place_settings s on s.place_id = p.id
     where p.id = p_place_id and p.closed_at is null
       and not coalesce(s.admin_vouchers_off, false)
       and coalesce(s.stripe_payments, true)) then
    return jsonb_build_object('ok', false, 'code', 'place_off');
  end if;

  -- The bid's own bonus: fixed for a bid of MESITA-7662 (decay 0), the
  -- falling number now for one sent before it.
  v_bps := public.wallet_bid_bonus_bps(v.created_at, v.start_bps, v.floor_bps, v.decay_bps_per_min, v_now);
  -- The bonus in whole units of the bid's currency, rounded down: whole
  -- pesos or whole dollars, both counted in hundredths.
  -- bid-amounts.ts bidBonusCents is the twin.
  v_bonus := (floor(v.amount_cents::numeric * v_bps / 10000 / 100) * 100)::integer;
  -- Mesita's 5% of the price, the one rate for every sale (MESITA-7647;
  -- money.ts MESITA_FEE_BPS_BID is the twin). Stored on the row and taken by
  -- the bid's charge when money_config.collect_fee is on (MESITA-6768).
  v_fee := floor(v.amount_cents::numeric * 500 / 10000)::integer;

  -- MESITA-6591: the first Accept's purchase carries the bid's id as its
  -- request_id, as before. A bid back to live after a refused Accept already
  -- has that row, failed: the next Accept, by another place, opens a fresh
  -- row under a new request_id (wallet_purchases_request_idx would answer
  -- `duplicate`).
  v_request := case
    when exists (select 1 from public.wallet_purchases where consumer_id = v.consumer_id and request_id = v.id)
      then gen_random_uuid()
    else v.id
  end;

  v_open := public.wallet_open_purchase(
    jsonb_build_object('consumer_id', v.consumer_id, 'place_id', p_place_id, 'amount_cents', v.amount_cents,
                       'currency', v.currency, 'livemode', v.livemode, 'stripe_account_id', p_stripe_account_id,
                       'voucher', 'bid', 'bonus_cents', v_bonus, 'application_fee_cents', v_fee,
                       'request_id', v_request, 'pay_source', 'card', 'pay_window_minutes', 10),
    '[]'::jsonb, null);
  if not coalesce((v_open ->> 'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'code',
      -- guest_cap (MESITA-7247): the guest would pass their own credit limit.
      -- The 5% fee rewrite (MESITA-7647) had dropped it; it is back.
      case when v_open ->> 'code' in ('place_cap', 'guest_cap') then v_open ->> 'code' else 'in_progress' end);
  end if;
  v_purchase := (v_open ->> 'purchase_id')::uuid;

  update public.wallet_bids
     set status = 'accepting', accepted_place_id = p_place_id, accepted_at = v_now, accepted_bonus_bps = v_bps,
         bonus_cents = v_bonus, purchase_id = v_purchase, updated_at = v_now
   where id = v.id;
  return jsonb_build_object('ok', true, 'status', 'accepting', 'purchase_id', v_purchase, 'bonus_bps', v_bps,
                            'bonus_cents', v_bonus, 'amount_cents', v.amount_cents, 'currency', v.currency,
                            'consumer_id', v.consumer_id, 'card_pm_id', v.card_pm_id, 'livemode', v.livemode);
end;
$function$;

CREATE OR REPLACE FUNCTION public.wallet_claim_gift(p_token_hash text, p_recipient_id uuid, p_livemode boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v public.wallet_gifts;
begin
  if p_recipient_id is null or p_token_hash is null then
    raise exception 'wallet_claim_gift: recipient and token_hash are required';
  end if;

  select * into v from public.wallet_gifts where token_hash = p_token_hash for update;
  if not found or v.livemode <> p_livemode then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  if v.status = 'claimed' then
    if v.recipient_id = p_recipient_id then
      return jsonb_build_object('ok', true, 'outcome', 'already_claimed', 'gift_id', v.id, 'place_id', v.place_id,
        'amount_cents', v.amount_cents, 'currency', v.currency, 'claimed_at', v.claimed_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'claimed');
  end if;
  if v.status = 'taken_back' then
    return jsonb_build_object('ok', false, 'code', 'taken_back');
  end if;
  if v.sender_id = p_recipient_id then
    return jsonb_build_object('ok', false, 'code', 'own_gift');
  end if;

  -- MESITA-7123: a gift of a Commerce account that is not open gives nothing.
  if v.commerce_account_id is distinct from internal.commerce_account_open_id(v.place_id) then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;

  perform public.wallet_lock(p_recipient_id, v.place_id);
  -- MESITA-7247: a gift past the guest's limit here stays open. Read under
  -- the place's money lock, the one a buy takes, so both cannot pass.
  perform internal.place_capacity_lock(v.place_id);
  declare
    g record;
  begin
    select * into g from public.guest_credit_room(p_recipient_id, v.place_id, v.currency, v.livemode);
    if g.limit_cents is null or g.held_cents + v.amount_cents > g.limit_cents then
      return jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', g.held_cents, 'limit_cents', g.limit_cents,
        'currency', v.currency);
    end if;
  end;

  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
  values (p_recipient_id, v.place_id, 'gift_in', v.amount_cents, v.currency, v.id, v.livemode, now());

  update public.wallet_gifts
     set status = 'claimed', recipient_id = p_recipient_id, claimed_at = now()
   where id = v.id
  returning * into v;

  return jsonb_build_object('ok', true, 'outcome', 'claimed', 'gift_id', v.id, 'place_id', v.place_id,
    'amount_cents', v.amount_cents, 'currency', v.currency, 'claimed_at', v.claimed_at);
end;
$function$;

CREATE OR REPLACE FUNCTION public.wallet_credit_purchase(p_purchase_id uuid, p_payment_intent text, p_available_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_bonus_available_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v public.wallet_purchases;
  v_kind text;
  v_at timestamptz := coalesce(p_available_at, now());
  -- A Postgres default cannot name another parameter: worked out here, so a
  -- caller that leaves the bonus time out never gets the bonus early.
  v_bonus_at timestamptz := coalesce(p_bonus_available_at,
                                     greatest(coalesce(p_available_at, now()), now() + interval '3 hours'));
  v_notification uuid;
begin
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- MESITA-6205: needs_review on a row never paid (the cron gave up on it,
  -- paid_at null, nothing uncovered) is a payment that arrived late: it is
  -- credited like an open one. already_paid is only for a row that was paid.
  if v.status in ('paid', 'refunded', 'partly_refunded')
     or (v.status = 'needs_review' and (v.paid_at is not null or v.uncovered_cents <> 0)) then
    return jsonb_build_object('ok', true, 'outcome', 'already_paid');
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  -- MESITA-7718: a Special purchase whose credit went back to its advance
  -- (it failed or expired) and is paid after all takes that credit from the
  -- same advance again, even past its face: the money is taken, so the credit
  -- is never refused. The advance stops selling once a special_small no
  -- longer fits; cron-wallet-reconcile reports the amount over the face. A
  -- closed advance counts it too and stays closed. Under the place's money
  -- lock, then the advance row.
  if v.special_advance_id is not null and v.given_back_cents > 0 then
    perform internal.place_capacity_lock(v.place_id);
    update public.special_advances
       set sold_cents = sold_cents + v.given_back_cents,
           status = case when status in ('selling', 'sold_out')
                         then internal.special_status_fit(face_cents, sold_cents + v.given_back_cents, currency) else status end,
           updated_at = now()
     where id = v.special_advance_id;
  end if;

  update public.wallet_purchases
     set status = 'paid', paid_at = now(), updated_at = now(),
         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
         -- MESITA-7718: the credit is the purchase's again; and a Special
         -- purchase paid without the application-fee mark owes Mesita's share.
         given_back_cents = 0,
         share_owed_cents = case when special_advance_id is not null and fee_collected is distinct from 'application_fee'
                                 then application_fee_cents else share_owed_cents end
   where id = p_purchase_id;

  v_kind := case when v.voucher is null then 'prepay' else 'voucher' end;
  -- MESITA-5145: what the guest paid is spendable at once; the bonus lands
  -- at its own time (3 hours after the charge).
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
  values (v.consumer_id, v.place_id, v_kind, v.amount_cents, v.currency, v.id, v.livemode, v_at);
  if v.bonus_cents > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
    values (v.consumer_id, v.place_id, 'bonus', v.bonus_cents, v.currency, v.id, v.livemode, v_bonus_at);
  end if;

  -- MESITA-5757: the guest is told, once per purchase, whoever credits it.
  -- A courtesy row never undoes the money: a failure is a warning, and the
  -- credit stands.
  begin
    v_notification := public.wallet_notify_purchase_credited(v.id, v_bonus_at);
  exception when others then
    raise warning 'wallet_credit_purchase: credit_arrived not written for %: %', v.id, sqlerrm;
  end;

  return jsonb_strip_nulls(jsonb_build_object(
    'ok', true, 'outcome', 'credited',
    'notification_id', v_notification,
    'consumer_id', v.consumer_id,
    'place_id', v.place_id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_consumer uuid := (p_lead ->> 'consumer_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_units text[];
  v_twin uuid;
  v_credit bigint;
  v_outstanding bigint;
  v_account uuid;
  v_limit bigint;
  v_total bigint;
  v_lead uuid;
  -- MESITA-7718: the Special branch.
  v_special boolean := internal.voucher_is_special(p_lead ->> 'voucher');
  v_stop text;
  v_price bigint;
  v_bonus bigint;
  v_share bigint;
  v_advance public.special_advances;
  -- Nested so the cast only ever runs on digits (AND promises no order).
  v_window smallint := case
    when (p_lead ->> 'pay_window_minutes') ~ '^[0-9]{1,3}$' then
      case when (p_lead ->> 'pay_window_minutes')::integer between 5 and 120
           then (p_lead ->> 'pay_window_minutes')::smallint end
  end;
  r jsonb;
begin
  -- One buy at a time per place: the checks and the rows below cannot
  -- interleave with another buy's.
  perform internal.place_capacity_lock(v_place);
  -- MESITA-7123: the twin, the limit and the signature below are the open
  -- Commerce account's.
  v_account := internal.commerce_account_open_id(v_place);
  -- MESITA-7718: one Special unit per purchase, and never beside another
  -- voucher. Asked of the request alone, before anything is read.
  if (v_special and jsonb_array_length(coalesce(p_followers, '[]'::jsonb)) > 0)
     or exists (select 1 from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x
                 where internal.voucher_is_special(x ->> 'voucher')) then
    return jsonb_build_object('ok', false, 'code', 'special_alone', 'field', 'items');
  end if;
  -- The same request again: the caller resumes its own row.
  if exists (select 1 from public.wallet_purchases
              where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  -- MESITA-5848: one open purchase per guest, place and units. The newest
  -- open twin answers; the caller resumes it.
  select array_agg(x ->> 'voucher' order by x ->> 'voucher' collate "C") into v_units
    from jsonb_array_elements(v_rows) x;
  select l.id into v_twin
    from public.wallet_purchases l
   where l.consumer_id = v_consumer
     and l.commerce_account_id = v_account
     and l.livemode = v_livemode
     and l.basket_lead_id is null
     and exists (select 1 from public.wallet_purchases o
                  where (o.id = l.id or o.basket_lead_id = l.id)
                    and (o.status in ('opening', 'open')
                         -- MESITA-5906: under review and never paid blocks
                         -- for 24 hours from the purchase, then no more.
                         or (o.status = 'needs_review' and o.paid_at is null
                             and o.created_at > now() - interval '24 hours')))
     and (select array_agg(u.voucher order by u.voucher collate "C") from public.wallet_purchases u
           where u.id = l.id or u.basket_lead_id = l.id) = v_units
   order by l.created_at desc, l.id desc
   limit 1;
  if v_twin is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'purchase_id', v_twin, 'twin', true);
  end if;
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  -- Everything the place owes its guests, whatever capacity it was sold under.
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode);

  if v_special then
    -- MESITA-7718: the Special sale. It reads Special capacity and an
    -- advance, never the standard limit: p_limit_cents is not read here.
    -- Nothing is written before the last refusal: a refusal returns, and a
    -- return commits.
    if not internal.collect_special_share() then
      return jsonb_build_object('ok', false, 'code', 'special_off');
    end if;
    -- Owner not current, guarantor missing, place closing, then no live
    -- special line (never one, or its Commerce account ended).
    v_stop := internal.special_place_stop(v_place, v_livemode);
    if v_stop is not null then
      return jsonb_build_object('ok', false, 'code', 'special_unavailable', 'reason', v_stop);
    end if;
    -- The bonus and Mesita's share are special_config's, recomputed here: a
    -- row that disagrees is refused, never repaired.
    v_price := (p_lead ->> 'amount_cents')::bigint;
    v_bonus := floor(v_price::numeric * internal.special_config_bps('bonus_bps') / 10000)::bigint;
    v_share := floor(v_price::numeric * (10000 - internal.special_config_bps('place_share_bps')) / 10000)::bigint;
    if v_price is null or v_price <= 0 or coalesce((p_lead ->> 'bonus_cents')::bigint, 0) <> v_bonus then
      return jsonb_build_object('ok', false, 'code', 'share_mismatch', 'field', 'bonus_cents', 'expected_cents', v_bonus);
    end if;
    if (p_lead ->> 'application_fee_cents') is null or (p_lead ->> 'application_fee_cents')::bigint <> v_share then
      return jsonb_build_object('ok', false, 'code', 'share_mismatch', 'field', 'application_fee_cents', 'expected_cents', v_share);
    end if;
    -- The oldest selling advance with room for the whole voucher (price and
    -- bonus). A voucher is never split across two advances.
    select * into v_advance
      from public.special_advances a
     where a.commerce_account_id = v_account
       and a.livemode = v_livemode
       and a.currency = p_lead ->> 'currency'
       and a.status = 'selling'
       and a.face_cents - a.sold_cents >= v_credit
     order by a.created_at, a.id
     limit 1
       for update;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'special_sold_out', 'voucher', p_lead ->> 'voucher',
        'left_count', coalesce((select sum(greatest(a.face_cents - a.sold_cents, 0) / v_credit)
                                  from public.special_advances a
                                 where a.commerce_account_id = v_account and a.livemode = v_livemode
                                   and a.currency = p_lead ->> 'currency' and a.status = 'selling'), 0)::integer);
    end if;
    -- The summed check: Standard and Special capacity together cap
    -- everything the place owes. The standard check itself is skipped.
    v_total := coalesce(public.place_credit_limit(v_place, v_livemode), 0) + public.place_special_limit(v_place, v_livemode);
    if v_outstanding + v_credit > v_total then
      return jsonb_build_object('ok', false, 'code', 'place_cap');
    end if;
  else
    -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
    -- a limit before an End cannot pass after it. The caller's value is a
    -- hint that can only lower it.
    v_limit := public.place_credit_limit(v_place, v_livemode);
    -- MESITA-7718: the summed check. Standard and Special capacity together
    -- cap everything the place owes its guests. With no live special line this
    -- is the standard limit, so it refuses nothing the line below does not.
    v_total := v_limit + public.place_special_limit(v_place, v_livemode);
    if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
    -- MESITA-7108: a new owner has not signed the Commerce account yet, so the
    -- place sells no credit (vouchers and bids both open here). Its lines, its
    -- switches and the credit guests hold stay as they are.
    if internal.place_closing(v_place) or exists (select 1 from public.loyalty_cards_contracts c
                where c.commerce_account_id = v_account and c.ended_at is null and (not c.owner_current or internal.commerce_guarantor_missing(c.id))) then
      v_limit := 0;
    end if;
    -- MESITA-7718: the standard limit is asked of the standard outstanding
    -- (Special credit takes none of it); the two together of everything owed.
    if v_limit is null
       or public.place_standard_outstanding(v_place, p_lead ->> 'currency', v_livemode) + v_credit > v_limit
       or v_outstanding + v_credit > v_total then
      return jsonb_build_object('ok', false, 'code', 'place_cap');
    end if;
  end if;
  -- MESITA-7247: and the guest's own limit here, under the same lock. A
  -- Special voucher counts toward it like any other.
  declare
    g record;
  begin
    select * into g from public.guest_credit_room(v_consumer, v_place, p_lead ->> 'currency', v_livemode);
    if g.limit_cents is null or g.held_cents + v_credit > g.limit_cents then
      return jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', g.held_cents, 'limit_cents', g.limit_cents);
    end if;
  end;
  begin
    -- MESITA-7718: the advance gives its credit in the same block as the
    -- rows, so a unique_violation below undoes both.
    if v_special then
      update public.special_advances
         set sold_cents = sold_cents + v_credit,
             status = internal.special_status_fit(face_cents, sold_cents + v_credit, currency),
             updated_at = now()
       where id = v_advance.id;
    end if;
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin, pay_window_minutes,
                                         special_advance_id)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window,
            case when v_special then v_advance.id end)
    returning id into v_lead;
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin, pay_window_minutes)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window);
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. It is the request_id
    -- of a buy already open: the caller resumes its own row.
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;

reset lock_timeout;

-- ROLLBACK: the definitions this file replaced, word for word.
--
--   === internal.commerce_account_ensure(uuid)
--
--   CREATE OR REPLACE FUNCTION internal.commerce_account_ensure(p_place_id uuid)
--    RETURNS uuid
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_id uuid;
--   begin
--     -- The place's money lock (wallet_open_purchase, admin_close_place): a row
--     -- that needs the open account and a termination run one after the other.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     v_id := internal.commerce_account_open_id(p_place_id);
--     if v_id is not null then
--       return v_id;
--     end if;
--     if exists (select 1 from public.commerce_accounts a where a.place_id = p_place_id) then
--       raise exception 'commerce_account_terminated: this place''s Commerce account is terminated'
--         using errcode = 'check_violation';
--     end if;
--     insert into public.commerce_accounts (place_id, number) values (p_place_id, 1) returning id into v_id;
--     return v_id;
--   end;
--   $function$;
--
--   === internal.special_give_back(uuid,bigint)
--
--   CREATE OR REPLACE FUNCTION internal.special_give_back(p_purchase_id uuid, p_credit_cents bigint)
--    RETURNS bigint
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v public.wallet_purchases;
--     a public.special_advances;
--     v_give bigint;
--   begin
--     -- The purchase row first (every caller already holds it), then the place's
--     -- money lock, then the advance row: the order the buy and the credit take.
--     select * into v from public.wallet_purchases where id = p_purchase_id for update;
--     if not found or v.special_advance_id is null or coalesce(p_credit_cents, 0) <= 0 then
--       return 0;
--     end if;
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v.place_id::text, 0));
--     -- Never more than the credit this purchase sold: a second call gives nothing.
--     v_give := least(p_credit_cents, v.amount_cents::bigint + coalesce(v.bonus_cents, 0) - v.given_back_cents);
--     if v_give <= 0 then
--       return 0;
--     end if;
--     select * into a from public.special_advances where id = v.special_advance_id for update;
--     -- A closed advance takes nothing back, and a missing one has nowhere to
--     -- put it: skipped, never an error.
--     if not found or a.status = 'closed' then
--       return 0;
--     end if;
--     v_give := least(v_give, a.sold_cents);
--     if v_give <= 0 then
--       return 0;
--     end if;
--     update public.special_advances
--        set sold_cents = sold_cents - v_give,
--            -- A paused advance stays paused: it takes the credit and sells none.
--            status = case when status in ('selling', 'sold_out')
--                          then internal.special_status_fit(face_cents, sold_cents - v_give, currency) else status end,
--            updated_at = now()
--      where id = a.id;
--     update public.wallet_purchases set given_back_cents = given_back_cents + v_give where id = v.id;
--     return v_give;
--   end;
--   $function$;
--
--   === internal.wallet_entry_link_lines(wallet_entries)
--
--   CREATE OR REPLACE FUNCTION internal.wallet_entry_link_lines(p_entry wallet_entries)
--    RETURNS void
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_left bigint := abs(p_entry.amount_cents);
--     v_take bigint;
--     v_special boolean := false;
--     r record;
--   begin
--     -- A gift moves credit between two guests; the place owes the same.
--     if p_entry.kind in ('gift_out', 'gift_in', 'gift_back') then
--       return;
--     end if;
--     -- MESITA-7123: the lines of the entry's own Commerce account.
--     -- One entry at a time per place, and never while a buy reads the limit.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_entry.place_id::text, 0));
--     if exists (select 1 from public.wallet_entry_lines k where k.entry_id = p_entry.id) then
--       return;
--     end if;
--
--     -- MESITA-7718: the entry's kind is its purchase's. The ledger kind says
--     -- nothing: 'voucher' and 'bonus' are written for every voucher alike.
--     if p_entry.purchase_id is not null then
--       select internal.voucher_is_special(w.voucher) into v_special
--         from public.wallet_purchases w where w.id = p_entry.purchase_id;
--       v_special := coalesce(v_special, false);
--     end if;
--
--     if p_entry.amount_cents > 0 then
--       -- Issuance: the oldest live line of the purchase's kind with room
--       -- (MESITA-6751: accepted only). Special credit never draws on a standard
--       -- line, nor the reverse; what no line of its kind can hold is a link with
--       -- no line.
--       for r in
--         select l.id,
--                l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
--           from public.place_credit_lines l
--          where l.commerce_account_id = p_entry.commerce_account_id
--            and l.livemode = p_entry.livemode
--            and l.currency = p_entry.currency
--            and l.kind = case when v_special then 'special' else 'standard' end
--            and l.status = 'approved'
--            and l.accepted_at is not null
--            and l.ended_at is null
--          order by l.signed_at, l.id
--       loop
--         exit when v_left = 0;
--         v_take := least(v_left, greatest(r.room_cents, 0));
--         if v_take > 0 then
--           insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, v_take);
--           v_left := v_left - v_take;
--         end if;
--       end loop;
--       if v_left > 0 then
--         insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, v_left);
--       end if;
--     else
--       -- MESITA-7718: a reversal of a Special purchase gives back first to the
--       -- special lines its own issuance drew on, each up to what this purchase
--       -- still has on it and to what the line still owes (a spend may have
--       -- repaid it since). No line goes below zero.
--       if v_special and p_entry.kind = 'reversal' then
--         for r in
--           select l.id, least(own.cents, b.owed_cents) as take_cents
--             from (select k.line_id, sum(k.amount_cents) as cents
--                     from public.wallet_entry_lines k
--                     join public.wallet_entries e on e.id = k.entry_id
--                    where e.purchase_id = p_entry.purchase_id and k.line_id is not null
--                    group by k.line_id) own
--             join public.place_credit_lines l on l.id = own.line_id and l.kind = 'special'
--            cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
--                                  from public.wallet_entry_lines k where k.line_id = l.id) b
--            where own.cents > 0 and b.owed_cents > 0
--            order by l.signed_at, l.id
--         loop
--           exit when v_left = 0;
--           v_take := least(v_left, r.take_cents);
--           if v_take > 0 then
--             insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take);
--             v_left := v_left - v_take;
--           end if;
--         end loop;
--       end if;
--       -- Then the oldest line that is owed, ended or not: of either kind for a
--       -- spend and for the rest of a Special reversal; standard only for a
--       -- reversal of any other purchase, so a standard refund never frees
--       -- Special capacity.
--       for r in
--         select l.id, b.owed_cents
--           from public.place_credit_lines l
--           cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
--                                 from public.wallet_entry_lines k where k.line_id = l.id) b
--          where l.commerce_account_id = p_entry.commerce_account_id
--            and l.livemode = p_entry.livemode
--            and l.currency = p_entry.currency
--            and (l.kind = 'standard' or v_special or p_entry.purchase_id is null)
--            and b.owed_cents > 0
--          order by l.signed_at, l.id
--       loop
--         exit when v_left = 0;
--         v_take := least(v_left, r.owed_cents);
--         -- A Special reversal may have linked this line above already: one link
--         -- per entry and line, so the two parts add up.
--         insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take)
--         on conflict on constraint wallet_entry_lines_once
--           do update set amount_cents = public.wallet_entry_lines.amount_cents + excluded.amount_cents;
--         v_left := v_left - v_take;
--       end loop;
--       if v_left > 0 then
--         insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, -v_left);
--       end if;
--     end if;
--   end;
--   $function$;
--
--   === admin_close_place(uuid,uuid,text)
--
--   CREATE OR REPLACE FUNCTION public.admin_close_place(p_place_id uuid, p_admin uuid, p_note text)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_note text := nullif(btrim(coalesce(p_note, '')), '');
--     v_place public.places%rowtype;
--     v_now timestamptz := now();
--   begin
--     if p_place_id is null or p_admin is null then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if v_note is null or length(v_note) > 500 then
--       return jsonb_build_object('ok', false, 'code', 'note_required');
--     end if;
--
--     -- The purchase lock a voucher buy takes (wallet_open_purchase, and
--     -- pay_bill_pay since MESITA-5875) first, in the same order they take it:
--     -- a buy that holds it finishes before the close and is then in flight on
--     -- the statement. A buy that read the switch before the close may still
--     -- open its purchase after it; it too is in flight on the live statement,
--     -- so its money is counted. Then the place row (no key update: a purchase row's
--     -- foreign key share lock never waits on it). Two closes at once: the
--     -- second reads the first's commit and answers already_closed.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     select * into v_place from public.places where id = p_place_id for no key update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     if v_place.closed_at is not null then
--       return jsonb_build_object('ok', false, 'code', 'already_closed', 'place_id', p_place_id,
--                                 'closed_at', v_place.closed_at, 'closed_by', v_place.closed_by,
--                                 'closed_note', v_place.closed_note);
--     end if;
--
--     update public.places
--        set closed_at = v_now, closed_by = p_admin, closed_note = v_note
--      where id = p_place_id;
--
--     -- MESITA-7097: closed_place_stays_hidden pauses it; the guests who said so
--     -- are answered.
--     update public.reports
--        set resolved_at = v_now, resolved_by = p_admin, resolution = 'closed', resolution_note = v_note
--      where place_id = p_place_id and category = 'place_closed' and resolved_at is null;
--
--     -- Mesita's two switches, as admin-place-offers-set writes them (the stamp
--     -- included). A place always has its settings row (places_children_init);
--     -- the insert covers one that does not.
--     insert into public.place_settings (place_id, admin_vouchers_off, admin_pay_off,
--                                        admin_offers_by, admin_offers_at, admin_offers_note)
--     values (p_place_id, true, true, p_admin, v_now, v_note)
--     on conflict (place_id) do update
--        set admin_vouchers_off = true,
--            admin_pay_off = true,
--            admin_offers_by = excluded.admin_offers_by,
--            admin_offers_at = excluded.admin_offers_at,
--            admin_offers_note = excluded.admin_offers_note;
--
--     return jsonb_build_object('ok', true, 'place_id', p_place_id, 'closed_at', v_now, 'closed_by', p_admin,
--                               'closed_note', v_note, 'admin_vouchers_off', true, 'admin_pay_off', true);
--   end;
--   $function$;
--
--   === admin_reopen_place(uuid,uuid,text)
--
--   CREATE OR REPLACE FUNCTION public.admin_reopen_place(p_place_id uuid, p_admin uuid, p_note text)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_note text := nullif(btrim(coalesce(p_note, '')), '');
--     v_place public.places%rowtype;
--     v_settings record;
--   begin
--     if p_place_id is null or p_admin is null then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if v_note is null or length(v_note) > 500 then
--       return jsonb_build_object('ok', false, 'code', 'note_required');
--     end if;
--     -- The locks admin_close_place takes, in its order: a reopen and a close at
--     -- once run one after the other.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     select * into v_place from public.places where id = p_place_id for no key update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     if v_place.closed_at is null then
--       return jsonb_build_object('ok', false, 'code', 'not_closed', 'place_id', p_place_id);
--     end if;
--
--     update public.places
--        set closed_at = null, closed_by = null, closed_note = null
--      where id = p_place_id;
--
--     select s.admin_vouchers_off, s.admin_pay_off into v_settings
--       from public.place_settings s where s.place_id = p_place_id;
--
--     return jsonb_build_object('ok', true, 'place_id', p_place_id, 'reopened_at', now(), 'reopened_by', p_admin,
--                               'was_closed_at', v_place.closed_at, 'note', v_note,
--                               'admin_vouchers_off', coalesce(v_settings.admin_vouchers_off, false),
--                               'admin_pay_off', coalesce(v_settings.admin_pay_off, false));
--   end;
--   $function$;
--
--   === commerce_account_debt_sync(uuid)
--
--   CREATE OR REPLACE FUNCTION public.commerce_account_debt_sync(p_commerce_account_id uuid)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     a public.commerce_accounts;
--     v_sent bigint;
--     v_now_owed bigint;
--   begin
--     select * into a from public.commerce_accounts where id = p_commerce_account_id;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || a.place_id::text, 0));
--     select * into a from public.commerce_accounts where id = p_commerce_account_id for update;
--     if a.status = 'open' then
--       return jsonb_build_object('ok', false, 'code', 'open');
--     end if;
--     -- MESITA-7128, MESITA-7131: a refund on its way or paid counts at what was
--     -- sent; one whose payout failed or came back follows the guest's credit.
--     select coalesce(sum(r.amount_cents), 0) into v_sent
--       from public.commerce_refunds r where r.commerce_account_id = a.id and internal.commerce_refund_sent(r.payout_id);
--     select v_sent + coalesce(sum(c.amount_cents), 0) into v_now_owed
--       from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
--      where not exists (select 1 from public.commerce_refunds r
--                         where r.commerce_account_id = a.id and internal.commerce_refund_sent(r.payout_id)
--                           and r.consumer_id is not distinct from c.consumer_id);
--
--     -- The place has paid: the refunds are what it paid for. A guest whose bank
--     -- or Stripe gave money back after that is staff's to look at.
--     if a.status in ('clearing', 'settled') then
--       if v_now_owed <> a.owed_cents then
--         perform public.wallet_note_finding('commerce_late_money', 'commerce_account', a.id,
--           jsonb_build_object('place_id', a.place_id, 'currency', a.owed_currency,
--                              'owed_cents', a.owed_cents, 'guests_credit_cents', v_now_owed));
--       end if;
--       return jsonb_build_object('ok', true, 'changed', false, 'status', a.status, 'owed_cents', a.owed_cents);
--     end if;
--
--     insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
--     select a.id, c.consumer_id, c.amount_cents, a.owed_currency, a.livemode
--       from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
--     on conflict on constraint commerce_refunds_one_per_guest
--        do update set amount_cents = excluded.amount_cents
--        where public.commerce_refunds.amount_cents <> excluded.amount_cents
--          and not internal.commerce_refund_sent(public.commerce_refunds.payout_id);
--     update public.commerce_refunds r set amount_cents = 0
--      where r.commerce_account_id = a.id and r.amount_cents > 0 and not internal.commerce_refund_sent(r.payout_id)
--        and not exists (select 1 from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
--                         where c.consumer_id is not distinct from r.consumer_id);
--
--     if v_now_owed = a.owed_cents then
--       return jsonb_build_object('ok', true, 'changed', false, 'status', a.status, 'owed_cents', a.owed_cents);
--     end if;
--     perform set_config('mesita.commerce_debt_sync', 'on', true);
--     update public.commerce_accounts
--        set owed_cents = v_now_owed,
--            status = case when v_now_owed = 0 then 'settled' else status end,
--            settled_at = case when v_now_owed = 0 then now() end
--      where id = a.id
--     returning * into a;
--     perform set_config('mesita.commerce_debt_sync', '', true);
--     raise log '[commerce-account] %', jsonb_build_object('commerce_account_id', a.id, 'owed_cents', a.owed_cents, 'status', a.status);
--     return jsonb_build_object('ok', true, 'changed', true, 'status', a.status, 'owed_cents', a.owed_cents);
--   end;
--   $function$;
--
--   === commerce_account_open(uuid,uuid,text)
--
--   CREATE OR REPLACE FUNCTION public.commerce_account_open(p_place_id uuid, p_admin uuid, p_note text)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_note text := nullif(btrim(coalesce(p_note, '')), '');
--     v_place public.places%rowtype;
--     v_last public.commerce_accounts;
--     v_new public.commerce_accounts;
--   begin
--     if p_place_id is null or p_admin is null then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if v_note is null or length(v_note) > 500 then
--       return jsonb_build_object('ok', false, 'code', 'note_required');
--     end if;
--     -- The order every other door takes them in: the place's verification lock
--     -- (a handover, a signature), its money lock (a sale, a close), its row.
--     perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     select * into v_place from public.places where id = p_place_id for no key update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     select * into v_last from public.commerce_accounts where place_id = p_place_id order by number desc limit 1;
--     if not found then
--       -- The first one opens by itself when the place connects Stripe.
--       return jsonb_build_object('ok', false, 'code', 'no_account');
--     end if;
--     if v_last.status = 'open' then
--       return jsonb_build_object('ok', false, 'code', 'already_open', 'number', v_last.number);
--     end if;
--     if v_last.status <> 'settled' then
--       return jsonb_build_object('ok', false, 'code', 'not_settled', 'number', v_last.number, 'status', v_last.status);
--     end if;
--     if v_place.closed_at is not null or v_place.status::text = 'archived' then
--       return jsonb_build_object('ok', false, 'code', 'place_closed');
--     end if;
--     if v_place.business_status is distinct from 'OPERATIONAL' then
--       return jsonb_build_object('ok', false, 'code', 'not_operating', 'google', v_place.business_status);
--     end if;
--
--     insert into public.commerce_accounts (place_id, number, opened_by)
--     values (p_place_id, v_last.number + 1, p_admin)
--     returning * into v_new;
--     -- MESITA-7108's rule, reused: an account no owner stands behind does not
--     -- charge, so the owner confirms Stripe again (or connects another) before
--     -- the new account sells. The signature and the lines start empty by
--     -- themselves: they belonged to the last account. The nil id, not null: a
--     -- place with no owner has a null one, which would read as confirmed.
--     update public.place_payment_accounts
--        set owner_id = '00000000-0000-0000-0000-000000000000' where place_id = p_place_id;
--     -- MESITA-7124: the end switched Mesita's two switches off; the new account
--     -- starts with them on. What it sells is still the owner's to turn on.
--     update public.place_settings
--        set admin_vouchers_off = false, admin_pay_off = false,
--            admin_offers_by = p_admin, admin_offers_at = now(), admin_offers_note = v_note
--      where place_id = p_place_id and (admin_vouchers_off or admin_pay_off);
--     raise log '[commerce-account] %', jsonb_build_object('place_id', p_place_id, 'opened', v_new.number, 'by', p_admin);
--     return jsonb_build_object('ok', true, 'place_id', p_place_id, 'commerce_account_id', v_new.id,
--                               'number', v_new.number, 'opened_at', v_new.opened_at, 'note', v_note);
--   end;
--   $function$;
--
--   === commerce_account_terminate(uuid,uuid,bigint,boolean,uuid,text,text)
--
--   CREATE OR REPLACE FUNCTION public.commerce_account_terminate(p_place_id uuid, p_commerce_account_id uuid, p_expected_cents bigint, p_livemode boolean, p_by uuid, p_role text, p_note text DEFAULT NULL::text)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_note text := nullif(btrim(coalesce(p_note, '')), '');
--     v_now timestamptz := now();
--     v_place public.places%rowtype;
--     a public.commerce_accounts;
--     v_currency text;
--     v_owed bigint;
--     v_flight text;
--     v_gifts integer := 0;
--     v_bids integer := 0;
--     v_notices jsonb := '[]'::jsonb;
--     r record;
--   begin
--     if p_place_id is null or p_commerce_account_id is null or p_livemode is null or p_by is null
--        or p_expected_cents is null or p_role is null or p_role not in ('owner', 'staff') then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if length(v_note) > 500 or (p_role = 'staff' and v_note is null) then
--       return jsonb_build_object('ok', false, 'code', 'note_required');
--     end if;
--     if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
--       return jsonb_build_object('ok', false, 'code', 'not_available');
--     end if;
--
--     -- The order every other door takes its locks in: the place's verification
--     -- lock (a handover, a signature); then each gift, the purchase it may pay
--     -- back and its sender's wallet; each bid; then the place's money lock (a
--     -- sale, a close) and its row.
--     perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
--     perform 1 from public.wallet_gifts g
--       where g.commerce_account_id = p_commerce_account_id and g.status = 'open' order by g.id for update;
--     perform 1 from public.wallet_purchases p
--       where p.commerce_account_id = p_commerce_account_id and p.uncovered_cents > 0 order by p.id for update;
--     for r in
--       select distinct g.sender_id from public.wallet_gifts g
--        where g.commerce_account_id = p_commerce_account_id and g.status = 'open' and g.sender_id is not null
--        order by g.sender_id
--     loop
--       perform public.wallet_lock(r.sender_id, p_place_id);
--     end loop;
--     perform 1 from public.wallet_bids b
--       where b.status in ('live', 'accepting')
--         and exists (select 1 from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = p_place_id)
--       order by b.id for update;
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     select * into v_place from public.places where id = p_place_id for no key update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     if p_role = 'owner' and internal.place_owner(p_place_id) is distinct from p_by then
--       return jsonb_build_object('ok', false, 'code', 'owner_only');
--     end if;
--     select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'no_account');
--     end if;
--     -- Ended already: the same answer, and nothing written.
--     if a.status <> 'open' then
--       return jsonb_build_object('ok', true, 'already', true, 'commerce_account_id', a.id, 'number', a.number,
--         'status', a.status, 'owed_cents', a.owed_cents, 'currency', a.owed_currency, 'terminated_at', a.terminated_at,
--         'notices', '[]'::jsonb);
--     end if;
--
--     v_flight := internal.commerce_account_in_flight(a.id, p_place_id, p_livemode);
--     if v_flight is not null then
--       return jsonb_build_object('ok', false, 'code', v_flight);
--     end if;
--     v_currency := lower(v_place.currency);
--     select coalesce(sum(c.amount_cents), 0) into v_owed
--       from internal.commerce_account_credit(a.id, v_currency, p_livemode) c;
--     if v_owed = 0 and not exists (select 1 from public.loyalty_cards_contracts c where c.commerce_account_id = a.id) then
--       return jsonb_build_object('ok', false, 'code', 'not_signed');
--     end if;
--     -- One debt, one currency: credit in another one would be left out of it.
--     if exists (select 1 from public.wallet_entries e
--                 where e.commerce_account_id = a.id and e.livemode = p_livemode and e.currency <> v_currency
--                 group by e.currency having sum(e.amount_cents) > 0) then
--       return jsonb_build_object('ok', false, 'code', 'other_currency');
--     end if;
--     if v_owed <> p_expected_cents then
--       return jsonb_build_object('ok', false, 'code', 'amount_changed', 'owed_cents', v_owed, 'currency', v_currency);
--     end if;
--
--     -- Bids: out of every live one; one sent to nobody else ends now, unaccepted,
--     -- and its guest hears so (wallet_bids_ended_notice). No card was charged.
--     for r in
--       select b.id, b.consumer_id from public.wallet_bids b
--         join public.wallet_bid_places k on k.bid_id = b.id and k.place_id = p_place_id
--        where b.status = 'live' order by b.id
--     loop
--       v_bids := v_bids + 1;
--       if exists (select 1 from public.wallet_bid_places k where k.bid_id = r.id and k.place_id <> p_place_id) then
--         delete from public.wallet_bid_places where bid_id = r.id and place_id = p_place_id;
--       else
--         update public.wallet_bids set status = 'expired', ended_at = v_now, updated_at = v_now where id = r.id;
--       end if;
--     end loop;
--
--     -- Gift links: back to who sent them. One whose sender no longer exists stays
--     -- as it is, unclaimable, and its amount stays in the debt.
--     for r in
--       select g.id, g.sender_id from public.wallet_gifts g
--        where g.commerce_account_id = a.id and g.status = 'open' and g.sender_id is not null order by g.id
--     loop
--       if public.wallet_take_back_gift(r.id, r.sender_id) ->> 'outcome' is distinct from 'taken_back' then
--         raise exception 'commerce_account_terminate: gift % did not come back', r.id;
--       end if;
--       v_gifts := v_gifts + 1;
--     end loop;
--
--     insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
--     select a.id, c.consumer_id, c.amount_cents, v_currency, p_livemode
--       from internal.commerce_account_credit(a.id, v_currency, p_livemode) c;
--     -- The debt is the refunds' own sum, and the sum the person confirmed.
--     if (select coalesce(sum(x.amount_cents), 0) from public.commerce_refunds x where x.commerce_account_id = a.id) <> v_owed then
--       raise exception 'commerce_account_terminate: the refunds do not sum to %', v_owed;
--     end if;
--
--     -- MESITA-7718: its advances close first. The face left is no longer
--     -- Mesita's to sell, and the place owes nothing for it.
--     with closed as (
--       update public.special_advances
--          set status = 'closed', closed_reason = 'commerce_account_terminated',
--              closed_at = v_now, closed_by = p_by, updated_at = v_now
--        where commerce_account_id = a.id and status <> 'closed'
--       returning id, greatest(face_cents - sold_cents, 0) as left_cents
--     )
--     insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
--     select 'update', 'succeeded', p_place_id, (select u.id from auth.users u where u.id = p_by),
--            'commerce-account-terminate',
--            jsonb_build_object('special_advance_id', c.id, 'action', 'close',
--                               'reason', 'commerce_account_terminated', 'remaining_face_cents', c.left_cents)
--       from closed c;
--     update public.commerce_accounts
--        set status = case when v_owed = 0 then 'settled' else 'payment_due' end,
--            terminated_at = v_now, terminated_by = p_by, terminated_role = p_role, terminated_note = v_note,
--            livemode = p_livemode, owed_cents = v_owed, owed_currency = v_currency,
--            settled_at = case when v_owed = 0 then v_now end
--      where id = a.id
--     returning * into a;
--
--     -- Its signature ends, and the owner's sales switches with it
--     -- (loyalty_cards_contracts_end); a request still waiting is withdrawn.
--     -- Mesita's two switches go off, so every door that sells, bids or opens a
--     -- bill answers what it already answers for a place that is off; they stay
--     -- off until staff open the next account.
--     update public.loyalty_cards_contracts
--        set ended_at = v_now, ended_by = p_by, end_reason = 'commerce_account_terminated'
--      where commerce_account_id = a.id and ended_at is null;
--     update public.place_credit_lines
--        set status = 'withdrawn', decided_by = p_by, decided_at = v_now
--      where commerce_account_id = a.id and status = 'pending';
--     insert into public.place_settings (place_id, admin_vouchers_off, admin_pay_off,
--                                        admin_offers_by, admin_offers_at, admin_offers_note)
--     values (p_place_id, true, true, p_by, v_now, 'Commerce account ended')
--     on conflict (place_id) do update
--        set admin_vouchers_off = true, admin_pay_off = true,
--            admin_offers_by = excluded.admin_offers_by,
--            admin_offers_at = excluded.admin_offers_at,
--            admin_offers_note = excluded.admin_offers_note;
--
--     -- Each guest with a refund, and the place's owner and editors (not whoever
--     -- just ended it). A notice never undoes the end.
--     begin
--       with told as (
--         insert into public.consumer_notifications (consumer_id, kind, payload)
--         select t.consumer_id, t.kind, jsonb_strip_nulls(jsonb_build_object(
--                  'key', t.key, 'commerce_account_id', a.id, 'place_id', p_place_id,
--                  'place_name', nullif(nullif(btrim(v_place.name), ''), '(unnamed)'),
--                  'place_photo_url', nullif(v_place.photos[1], ''),
--                  'amount_cents', t.amount_cents, 'currency', upper(v_currency), 'livemode', p_livemode))
--           from (select x.consumer_id, 'credit_locked' as kind, x.id::text as key, x.amount_cents
--                   from public.commerce_refunds x where x.commerce_account_id = a.id
--                 union all
--                 select m.consumer_id, 'commerce_ended', a.id::text || ':' || m.consumer_id::text, a.owed_cents
--                   from public.place_members m
--                  where m.place_id = p_place_id and m.revoked_at is null and m.role in ('owner', 'editor')
--                    and m.consumer_id <> p_by
--                 union all
--                 -- MESITA-7130: who signed to answer for it, when there is a debt.
--                 select g.consumer_id, 'guarantor_debt', a.id::text || ':' || g.consumer_id::text, a.owed_cents
--                   from internal.commerce_account_guarantor(a.id) g
--                  where v_owed > 0 and g.consumer_id <> p_by) t
--           join public.consumers c on c.id = t.consumer_id and c.deleted_at is null
--         returning id, consumer_id, kind, payload
--       )
--       select coalesce(jsonb_agg(jsonb_build_object('id', told.id, 'consumer_id', told.consumer_id,
--                                                    'kind', told.kind, 'payload', told.payload)), '[]'::jsonb)
--         into v_notices from told;
--       -- MESITA-7130: the notices log of the case file.
--       insert into public.commerce_account_notices (commerce_account_id, sent_to, how, sent_on)
--       select a.id, case n ->> 'kind' when 'guarantor_debt' then 'guarantor' else 'owner' end, 'in_app', v_now::date
--         from jsonb_array_elements(v_notices) n
--        where n ->> 'kind' = 'guarantor_debt'
--           or (n ->> 'kind' = 'commerce_ended' and (n ->> 'consumer_id')::uuid = internal.place_owner(p_place_id));
--     exception when others then
--       raise warning 'commerce_account_terminate: notices not written for %: %', a.id, sqlerrm;
--       v_notices := '[]'::jsonb;
--     end;
--
--     raise log '[commerce-account] %', jsonb_build_object('place_id', p_place_id, 'ended', a.number, 'role', p_role, 'owed_cents', v_owed);
--     return jsonb_build_object('ok', true, 'already', false, 'commerce_account_id', a.id, 'number', a.number,
--       'status', a.status, 'owed_cents', a.owed_cents, 'currency', a.owed_currency, 'terminated_at', a.terminated_at,
--       'guests', (select count(x.consumer_id) from public.commerce_refunds x where x.commerce_account_id = a.id),
--       'gifts', v_gifts, 'bids', v_bids, 'notices', v_notices);
--   end;
--   $function$;
--
--   === commerce_collection_move(uuid,uuid,text,text,text,uuid)
--
--   CREATE OR REPLACE FUNCTION public.commerce_collection_move(p_place_id uuid, p_commerce_account_id uuid, p_action text, p_agency text, p_note text, p_by uuid)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     a public.commerce_accounts;
--     v_agency text := nullif(btrim(coalesce(p_agency, '')), '');
--     v_note text := nullif(btrim(coalesce(p_note, '')), '');
--     v_from text := case p_action when 'send' then 'payment_due' when 'take_back' then 'in_collection' when 'not_recovered' then 'in_collection' end;
--     v_to text := case p_action when 'send' then 'in_collection' when 'take_back' then 'payment_due' when 'not_recovered' then 'in_collection' end;
--   begin
--     if not internal.commerce_terminate_on() then
--       return jsonb_build_object('ok', false, 'code', 'not_available');
--     end if;
--     if p_place_id is null or p_commerce_account_id is null or p_by is null or v_from is null then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if p_action = 'send' and (v_agency is null or length(v_agency) > 200) then
--       return jsonb_build_object('ok', false, 'code', 'agency_required');
--     end if;
--     if v_note is null or length(v_note) > 1000 then
--       return jsonb_build_object('ok', false, 'code', 'note_required');
--     end if;
--     -- The place's money lock: a payment that lands at this moment comes first
--     -- or after, never in between.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'no_account');
--     end if;
--     if a.status <> v_from then
--       return jsonb_build_object('ok', false, 'code', case p_action when 'send' then 'not_payment_due' else 'not_in_collection' end, 'status', a.status);
--     end if;
--     if p_action = 'not_recovered' then
--       if a.not_recovered_at is not null then
--         return jsonb_build_object('ok', false, 'code', 'already_not_recovered', 'status', a.status);
--       end if;
--       -- Money of this debt is with Mesita and staff have not decided about it.
--       if exists (select 1 from public.commerce_debt_payments d where d.commerce_account_id = a.id and d.status = 'needs_review') then
--         return jsonb_build_object('ok', false, 'code', 'payment_in_review', 'status', a.status);
--       end if;
--     end if;
--     update public.commerce_accounts
--        set status = v_to, not_recovered_at = case when p_action = 'not_recovered' then now() end
--      where id = a.id;
--     insert into public.commerce_collection_events (commerce_account_id, kind, agency, note, by_id, by_email)
--     values (a.id, case p_action when 'send' then 'sent' when 'take_back' then 'taken_back' else 'not_recovered' end,
--             case when p_action = 'send' then v_agency end, v_note, p_by, (select u.email from auth.users u where u.id = p_by));
--     raise log '[commerce-collection] %', jsonb_build_object('commerce_account_id', a.id, 'action', p_action, 'status', v_to, 'by', p_by);
--     return jsonb_build_object('ok', true, 'status', v_to);
--   end;
--   $function$;
--
--   === commerce_debt_payment_open(uuid,uuid,text,uuid,boolean,bigint)
--
--   CREATE OR REPLACE FUNCTION public.commerce_debt_payment_open(p_place_id uuid, p_commerce_account_id uuid, p_paid_by text, p_payer_id uuid, p_livemode boolean, p_min_cents bigint DEFAULT 0)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     a public.commerce_accounts;
--     p public.commerce_debt_payments;
--     v_quote jsonb;
--     v_late bigint;
--   begin
--     if p_place_id is null or p_commerce_account_id is null or p_livemode is null
--        or p_paid_by is null or p_paid_by not in ('owner', 'guarantor') or (p_paid_by = 'owner' and p_payer_id is null) then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
--       return jsonb_build_object('ok', false, 'code', 'not_available');
--     end if;
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     if p_paid_by = 'owner' and internal.place_owner(p_place_id) is distinct from p_payer_id then
--       return jsonb_build_object('ok', false, 'code', 'owner_only');
--     end if;
--     select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'no_account');
--     end if;
--     if a.status = 'open' then
--       return jsonb_build_object('ok', false, 'code', 'not_ended');
--     end if;
--     if a.livemode <> p_livemode then
--       return jsonb_build_object('ok', false, 'code', 'other_mode');
--     end if;
--     -- The debt is what the guests hold now, never what a screen says.
--     perform public.commerce_account_debt_sync(a.id);
--     select * into a from public.commerce_accounts where id = a.id;
--     if a.status not in ('payment_due', 'in_collection') then
--       return jsonb_build_object('ok', false, 'code', 'already_paid', 'status', a.status);
--     end if;
--     if exists (select 1 from public.commerce_debt_payments x where x.commerce_account_id = a.id and x.status = 'needs_review') then
--       return jsonb_build_object('ok', false, 'code', 'payment_in_review');
--     end if;
--
--     select c.late_cents into v_late from public.commerce_debt_config c where c.currency = a.owed_currency;
--     select * into p from public.commerce_debt_payments x
--      where x.commerce_account_id = a.id and x.status = 'open' for update;
--     if found then
--       if p.stripe_checkout_session_id is null then
--         -- Its start is between this row and Stripe's answer, or died there.
--         if p.created_at > now() - interval '2 minutes' then
--           return jsonb_build_object('ok', false, 'code', 'in_progress');
--         end if;
--         update public.commerce_debt_payments set status = 'expired', updated_at = now() where id = p.id;
--       elsif p.paid_by = p_paid_by and p.payer_id is not distinct from p_payer_id and p.debt_cents = a.owed_cents
--             and p.late_cents = coalesce(v_late, 0) then
--         return jsonb_build_object('ok', true, 'result', 'resume', 'payment', internal.commerce_debt_payment_json(p));
--       else
--         -- The debt moved, or another person pays: its Checkout ends first.
--         return jsonb_build_object('ok', true, 'result', 'replace', 'payment', internal.commerce_debt_payment_json(p));
--       end if;
--     end if;
--     v_quote := internal.commerce_debt_quote(a.owed_cents, a.owed_currency, p_min_cents);
--     if (v_quote ->> 'ok') is distinct from 'true' then
--       return v_quote;
--     end if;
--
--     insert into public.commerce_debt_payments (commerce_account_id, paid_by, payer_id, debt_cents, fee_cents, late_cents, currency, livemode)
--     values (a.id, p_paid_by, p_payer_id, a.owed_cents, (v_quote ->> 'fee_cents')::bigint, (v_quote ->> 'late_cents')::bigint,
--             a.owed_currency, a.livemode)
--     returning * into p;
--     raise log '[commerce-debt] %', jsonb_build_object('opened', p.id, 'commerce_account_id', a.id, 'paid_by', p.paid_by,
--                                                       'debt_cents', p.debt_cents, 'total_cents', p.total_cents);
--     return jsonb_build_object('ok', true, 'result', 'opened', 'payment', internal.commerce_debt_payment_json(p));
--   end;
--   $function$;
--
--   === commerce_debt_payment_sync(uuid,jsonb)
--
--   CREATE OR REPLACE FUNCTION public.commerce_debt_payment_sync(p_payment_id uuid, p_stripe jsonb)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     a public.commerce_accounts;
--     p public.commerce_debt_payments;
--     v_was text;
--     v_to text;
--     v_why text;
--     v_dispute_id text := p_stripe -> 'dispute' ->> 'id';
--     v_dispute text := p_stripe -> 'dispute' ->> 'status';
--     v_refunded bigint;
--     v_bal jsonb := case when jsonb_typeof(p_stripe -> 'balance') = 'object' then p_stripe -> 'balance' end;
--     v_drop text;
--   begin
--     select * into p from public.commerce_debt_payments where id = p_payment_id;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     if p.paid_by = 'transfer' or p_stripe is null then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     select * into a from public.commerce_accounts where id = p.commerce_account_id;
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || a.place_id::text, 0));
--     select * into a from public.commerce_accounts where id = a.id for update;
--     select * into p from public.commerce_debt_payments where id = p_payment_id for update;
--     v_was := p.status;
--
--     if coalesce((p_stripe ->> 'paid')::boolean, false) is not true then
--       if p.status = 'open' then
--         update public.commerce_debt_payments
--            set status = case when p_stripe ->> 'session' = 'expired' then 'expired' else status end,
--                checked_at = now(), updated_at = now()
--          where id = p.id returning * into p;
--       end if;
--       return jsonb_build_object('ok', true, 'changed', p.status <> v_was, 'status', p.status, 'account_status', a.status);
--     end if;
--
--     -- Two answers may land out of order. A dispute only moves forward, and
--     -- money sent back never comes back.
--     if p.stripe_dispute_id is not null and (
--          v_dispute_id is null
--          or (v_dispute_id = p.stripe_dispute_id
--              and array_position(array['watch', 'open'], v_dispute) is not null
--              and coalesce(array_position(array['watch', 'open'], p.dispute_status), 3) > array_position(array['watch', 'open'], v_dispute))) then
--       v_dispute_id := p.stripe_dispute_id;
--       v_dispute := p.dispute_status;
--     end if;
--     v_refunded := greatest(coalesce((p_stripe ->> 'refunded_cents')::bigint, 0), p.refunded_cents);
--
--     -- All of what was charged went back, whatever was charged.
--     if v_refunded > 0 and v_refunded >= coalesce((p_stripe ->> 'amount_cents')::bigint, p.total_cents) then
--       v_to := 'refunded';
--     elsif v_dispute in ('open', 'lost') then
--       v_to := 'disputed';
--     elsif (p_stripe ->> 'amount_cents')::bigint is distinct from p.total_cents
--           or lower(p_stripe ->> 'currency') is distinct from p.currency
--           or (p_stripe ->> 'livemode')::boolean is distinct from p.livemode then
--       v_to := 'needs_review';
--       v_why := 'amount_mismatch';
--     elsif p.status in ('clearing', 'settled') then
--       -- Sending back what was paid over the debt leaves the debt whole.
--       if v_refunded > p.debt_cents - a.owed_cents then
--         v_to := 'needs_review';
--         v_why := 'part_refunded';
--       else
--         v_to := p.status;
--       end if;
--     else
--       -- It comes in now: the debt it must cover is the debt of now.
--       perform public.commerce_account_debt_sync(a.id);
--       select * into a from public.commerce_accounts where id = a.id;
--       v_to := 'needs_review';
--       if a.status not in ('payment_due', 'in_collection') then
--         v_why := 'not_owed';
--       elsif p.debt_cents < a.owed_cents then
--         v_why := 'debt_rose';
--       elsif v_refunded > p.debt_cents - a.owed_cents then
--         v_why := 'part_refunded';
--       else
--         v_to := 'clearing';
--       end if;
--     end if;
--
--     if v_to = 'clearing' and v_was not in ('clearing', 'settled') then
--       -- Another Checkout of this debt still open has nothing left to pay.
--       update public.commerce_debt_payments set status = 'expired', updated_at = now()
--        where commerce_account_id = a.id and status = 'open' and id <> p.id
--       returning stripe_checkout_session_id into v_drop;
--     end if;
--
--     update public.commerce_debt_payments set
--       status = v_to,
--       review_reason = v_why,
--       stripe_checkout_session_id = coalesce(stripe_checkout_session_id, p_stripe ->> 'session_id'),
--       stripe_payment_intent_id = coalesce(stripe_payment_intent_id, p_stripe ->> 'payment_intent'),
--       stripe_charge_id = coalesce(stripe_charge_id, p_stripe ->> 'charge'),
--       stripe_dispute_id = v_dispute_id,
--       dispute_status = v_dispute,
--       refunded_cents = v_refunded,
--       paid_at = coalesce(paid_at, now()),
--       settled_at = case when v_to = 'settled' then settled_at end,
--       available_on = coalesce((v_bal ->> 'available_on')::timestamptz, available_on),
--       settled_currency = coalesce(v_bal ->> 'currency', settled_currency),
--       settled_cents = coalesce((v_bal ->> 'amount_cents')::bigint, settled_cents),
--       stripe_fee_cents = coalesce((v_bal ->> 'fee_cents')::bigint, stripe_fee_cents),
--       settled_rate = coalesce((v_bal ->> 'rate')::numeric, settled_rate),
--       checked_at = now(),
--       updated_at = now()
--     where id = p.id returning * into p;
--
--     if v_to = 'clearing' and v_was not in ('clearing', 'settled') then
--       update public.commerce_accounts set status = 'clearing' where id = a.id returning * into a;
--       if p.debt_cents > a.owed_cents then
--         perform public.wallet_note_finding('commerce_debt_overpaid', 'commerce_debt_payment', p.id,
--           jsonb_build_object('place_id', a.place_id, 'currency', p.currency, 'paid_cents', p.debt_cents, 'owed_cents', a.owed_cents));
--       end if;
--     elsif v_was in ('clearing', 'settled') and v_to not in ('clearing', 'settled') then
--       update public.commerce_accounts set status = 'payment_due', settled_at = null where id = a.id;
--       perform public.commerce_account_debt_sync(a.id);
--       select * into a from public.commerce_accounts where id = a.id;
--     end if;
--     if v_to = 'needs_review' then
--       perform public.wallet_note_finding('commerce_debt_review', 'commerce_debt_payment', p.id,
--         jsonb_build_object('place_id', a.place_id, 'why', v_why, 'currency', p.currency, 'paid_cents', p.total_cents, 'owed_cents', a.owed_cents));
--     elsif v_to = 'disputed' and v_was <> 'disputed' then
--       perform public.wallet_note_finding('commerce_debt_disputed', 'commerce_debt_payment', p.id,
--         jsonb_build_object('place_id', a.place_id, 'currency', p.currency, 'paid_cents', p.total_cents));
--     end if;
--
--     -- Settled only when Stripe says the money is available now.
--     if v_to = 'clearing' and coalesce((v_bal ->> 'available')::boolean, false) then
--       update public.commerce_debt_payments set status = 'settled', settled_at = now() where id = p.id returning * into p;
--       update public.commerce_accounts set status = 'settled', settled_at = now() where id = a.id returning * into a;
--     end if;
--
--     if p.status <> v_was then
--       raise log '[commerce-debt] %', jsonb_build_object('payment', p.id, 'commerce_account_id', a.id, 'from', v_was,
--                                                         'to', p.status, 'why', p.review_reason, 'account', a.status);
--     end if;
--     return jsonb_build_object('ok', true, 'changed', p.status <> v_was, 'status', p.status, 'review_reason', p.review_reason,
--                               'account_status', a.status, 'available_on', p.available_on, 'drop_session', v_drop);
--   end;
--   $function$;
--
--   === commerce_debt_transfer_record(uuid,uuid,bigint,text,text,boolean,uuid)
--
--   CREATE OR REPLACE FUNCTION public.commerce_debt_transfer_record(p_place_id uuid, p_commerce_account_id uuid, p_amount_cents bigint, p_reference text, p_note text, p_livemode boolean, p_by uuid)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     a public.commerce_accounts;
--     p public.commerce_debt_payments;
--     v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
--     v_note text := nullif(btrim(coalesce(p_note, '')), '');
--     v_late bigint;
--   begin
--     if p_place_id is null or p_commerce_account_id is null or p_amount_cents is null or p_livemode is null or p_by is null then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if v_reference is null or length(v_reference) > 200 then
--       return jsonb_build_object('ok', false, 'code', 'reference_required');
--     end if;
--     if v_note is null or length(v_note) > 500 then
--       return jsonb_build_object('ok', false, 'code', 'note_required');
--     end if;
--     if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
--       return jsonb_build_object('ok', false, 'code', 'not_available');
--     end if;
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'no_account');
--     end if;
--     if a.status = 'open' then
--       return jsonb_build_object('ok', false, 'code', 'not_ended');
--     end if;
--     if a.livemode <> p_livemode then
--       return jsonb_build_object('ok', false, 'code', 'other_mode');
--     end if;
--     perform public.commerce_account_debt_sync(a.id);
--     select * into a from public.commerce_accounts where id = a.id;
--     if a.status not in ('payment_due', 'in_collection') then
--       select * into p from public.commerce_debt_payments x
--        where x.commerce_account_id = a.id and x.status = 'settled' and x.paid_by = 'transfer' and x.reference = v_reference;
--       if found then
--         return jsonb_build_object('ok', true, 'already', true, 'status', a.status, 'payment', internal.commerce_debt_payment_json(p));
--       end if;
--       return jsonb_build_object('ok', false, 'code', 'already_paid', 'status', a.status);
--     end if;
--     select * into p from public.commerce_debt_payments x
--      where x.commerce_account_id = a.id and x.status in ('open', 'needs_review')
--      order by (x.status = 'needs_review') desc limit 1;
--     if found then
--       return jsonb_build_object('ok', false, 'code', case p.status when 'open' then 'payment_open' else 'payment_in_review' end,
--                                 'payment', internal.commerce_debt_payment_json(p));
--     end if;
--     select c.late_cents into v_late from public.commerce_debt_config c where c.currency = a.owed_currency;
--     v_late := coalesce(v_late, 0);
--     if p_amount_cents <> a.owed_cents + v_late then
--       return jsonb_build_object('ok', false, 'code', 'amount_mismatch', 'owed_cents', a.owed_cents + v_late, 'currency', a.owed_currency);
--     end if;
--
--     insert into public.commerce_debt_payments (commerce_account_id, paid_by, recorded_by, debt_cents, fee_cents, late_cents,
--                                                currency, livemode, status, note, reference, paid_at, settled_at)
--     values (a.id, 'transfer', p_by, a.owed_cents, 0, v_late, a.owed_currency, a.livemode, 'settled', v_note, v_reference, now(), now())
--     returning * into p;
--     -- A person saw the money: it clears and settles in one step.
--     update public.commerce_accounts set status = 'clearing' where id = a.id;
--     update public.commerce_accounts set status = 'settled', settled_at = now() where id = a.id returning * into a;
--     raise log '[commerce-debt] %', jsonb_build_object('transfer', p.id, 'commerce_account_id', a.id, 'debt_cents', p.debt_cents, 'by', p_by);
--     return jsonb_build_object('ok', true, 'already', false, 'status', a.status, 'payment', internal.commerce_debt_payment_json(p));
--   end;
--   $function$;
--
--   === pay_bill_pay(uuid,timestamp with time zone)
--
--   CREATE OR REPLACE FUNCTION public.pay_bill_pay(p_bill_id uuid, p_now timestamp with time zone DEFAULT now())
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     b public.pay_bills;
--     w public.wallet_payments;
--     v_earn integer;
--     v_line text;
--     v_bps integer;
--     r record;
--     v_amount integer;
--   begin
--     select * into b from public.pay_bills where id = p_bill_id;
--     if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
--     perform public.wallet_lock(b.consumer_id, b.place_id);
--     -- MESITA-5875: the place's buy lock, the one wallet_open_purchase's
--     -- first-timer check reads under: a Welcome open waits for this bill, or
--     -- this bill for it.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || b.place_id::text, 0));
--     select * into b from public.pay_bills where id = p_bill_id for update;
--     if b.status = 'paid' then
--       return jsonb_build_object('ok', true, 'outcome', 'already', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
--     end if;
--     if b.status <> 'accepted' or b.tender is null then
--       return jsonb_build_object('ok', false, 'code', 'released', 'end_reason', b.end_reason);
--     end if;
--     -- MESITA-6653: a card bill closes only through pay_bill_card_paid, which
--     -- marks its card row paid first. Every other door (the waiter's Receive,
--     -- an accept) gets card_pending.
--     if b.tender = 'card' and not exists (
--          select 1 from public.wallet_payments x where x.bill_id = b.id and x.part = 'card' and x.paid_at is not null) then
--       return jsonb_build_object('ok', false, 'code', 'card_pending');
--     end if;
--
--     -- A card bill's row is already paid (pay_bill_card_paid); a failed card
--     -- row of an earlier version is never the one to pay.
--     if b.tender is distinct from 'card' then
--       select * into w from public.wallet_payments
--        where bill_id = b.id order by created_at desc limit 1 for update;
--       if found and w.paid_at is null then
--         if w.status not in ('opening', 'open') then
--           return jsonb_build_object('ok', false, 'code', 'released');
--         end if;
--         update public.wallet_payments set status = 'paid', paid_at = p_now, updated_at = now() where id = w.id;
--         if w.credit_cents > 0 then
--           insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
--           values (w.consumer_id, w.place_id, 'spend', -w.credit_cents, w.currency, w.id, w.livemode, p_now);
--         end if;
--       end if;
--     end if;
--
--     update public.pay_bills
--        set status = 'paid', paid_at = p_now, charging_at = coalesce(charging_at, p_now), updated_at = p_now
--      where id = b.id;
--
--     -- The cashback (was the pay_tabs_grant_cashback trigger). MESITA-6653: the
--     -- card part earns it as the cash part does (what was not credit, tip out).
--     begin
--       v_earn := case b.tender
--         when 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents
--         when 'card' then coalesce(b.card_cents, 0) - b.tip_cents
--         else 0 end;
--       if v_earn > 0 and b.consumer_id is not null
--          and (b.cashback_bps is not null
--               or exists (select 1 from public.place_settings s where s.place_id = b.place_id and s.loyalty_cards))
--          and not exists (select 1 from public.wallet_entries e where e.bill_id = b.id and e.kind = 'cashback') then
--         v_line := case when b.cashback_bps is not null then coalesce(b.cashback_line, 'returning') else 'returning' end;
--         select * into r from public.place_cashback_rates(b.place_id);
--         v_bps := coalesce(b.cashback_bps, case v_line when 'returning' then r.returning_bps else 0 end);
--         v_amount := least((v_earn::bigint * coalesce(v_bps, 0) / 10000)::integer, public.visit_cashback_cap_cents());
--         if v_amount > 0 then
--           insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, bill_id, livemode, available_at, reason)
--           values (b.consumer_id, b.place_id, 'cashback', v_amount, lower(b.currency), b.id, b.livemode,
--                   p_now + interval '1 hour', v_line);
--         end if;
--       end if;
--     exception when others then
--       raise warning 'pay_bill_pay cashback (%): %', b.id, sqlerrm;
--     end;
--
--     -- MESITA-5809: the guest is told, once per bill, whichever path paid it. A
--     -- courtesy row never undoes the payment: a failure is a warning, and the
--     -- bill stays paid.
--     begin
--       perform public.pay_bill_notify_paid(b.id);
--     exception when others then
--       raise warning 'pay_bill_pay: bill_paid not written for %: %', b.id, sqlerrm;
--     end;
--
--     raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'paid', 'tender', b.tender);
--     return jsonb_build_object('ok', true, 'outcome', 'closed', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
--   end $function$;
--
--   === place_close(uuid,uuid,text,boolean,text)
--
--   CREATE OR REPLACE FUNCTION public.place_close(p_place_id uuid, p_owner uuid, p_action text, p_livemode boolean, p_by text)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_state jsonb;
--     v_owed bigint;
--     v_currency text;
--     v_status text;
--     r record;
--   begin
--     if p_action is null or p_action not in ('close', 'cancel') or p_livemode is null then
--       raise exception 'place_close: bad call (%)', p_action;
--     end if;
--     perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
--     if p_owner is null or internal.place_owner(p_place_id) is distinct from p_owner then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     if p_action = 'cancel' then
--       update public.place_handovers set closing_at = null where place_id = p_place_id and move_to_email is not null;
--       delete from public.place_handovers where place_id = p_place_id and move_to_email is null;
--       return jsonb_build_object('ok', true, 'code', 'open');
--     end if;
--
--     -- Bids, then the sale lock: the order commerce_account_terminate takes, so
--     -- no sale lands between the amount read here and the close.
--     perform 1 from public.wallet_bids b
--       where b.status in ('live', 'accepting')
--         and exists (select 1 from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = p_place_id)
--       order by b.id for update;
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     for r in
--       select b.id from public.wallet_bids b
--         join public.wallet_bid_places k on k.bid_id = b.id and k.place_id = p_place_id
--        where b.status = 'live' order by b.id
--     loop
--       if exists (select 1 from public.wallet_bid_places k where k.bid_id = r.id and k.place_id <> p_place_id) then
--         delete from public.wallet_bid_places where bid_id = r.id and place_id = p_place_id;
--       else
--         update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now() where id = r.id;
--       end if;
--     end loop;
--
--     v_state := public.commerce_account_state(p_place_id, p_livemode);
--     -- Null for a place that never had a Commerce account.
--     v_status := v_state ->> 'status';
--     v_owed := case when coalesce(v_status, 'settled') = 'settled' then 0
--                    else coalesce((v_state ->> 'owed_cents')::bigint, 0) end;
--     v_currency := v_state ->> 'currency';
--     -- The state reads the place's currency of today. Credit sold in another one
--     -- is owed just the same (commerce_account_terminate: other_currency).
--     if v_owed = 0 then
--       select e.currency, sum(e.amount_cents) into v_currency, v_owed
--         from public.wallet_entries e
--        where e.commerce_account_id = internal.commerce_account_open_id(p_place_id) and e.livemode = p_livemode
--        group by e.currency having sum(e.amount_cents) > 0
--        order by e.currency limit 1;
--       v_owed := coalesce(v_owed, 0);
--       v_currency := coalesce(v_currency, v_state ->> 'currency');
--     end if;
--     -- Commerce first (MESITA-7658): the place stays while its Commerce account
--     -- is open and signed, owes, has money in flight, or ended and is not settled.
--     if v_owed > 0 or v_state ->> 'in_flight' is not null
--        or v_status in ('payment_due', 'in_collection', 'clearing')
--        or (v_status = 'open' and coalesce((v_state ->> 'signed')::boolean, false)) then
--       insert into public.place_handovers (place_id, owner_id, closing_at)
--       values (p_place_id, p_owner, now())
--       on conflict (place_id) do update
--         set closing_at = coalesce(public.place_handovers.closing_at, now()), move_to_email = null, move_at = null;
--       return jsonb_build_object('ok', true, 'code', 'closing', 'owed_cents', v_owed, 'currency', v_currency,
--                                 'commerce', coalesce(v_status, 'open'));
--     end if;
--
--     perform internal.place_asks_end(p_place_id);
--     -- The trigger place_members_handover ends the place's handover with its owner.
--     update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
--      where place_id = p_place_id and revoked_at is null;
--     return jsonb_build_object('ok', true, 'code', 'removed');
--   end;
--   $function$;
--
--   === place_transfer(uuid,text,uuid,text,text,boolean,bigint,text)
--
--   CREATE OR REPLACE FUNCTION public.place_transfer(p_place_id uuid, p_action text, p_actor uuid, p_email text, p_by text, p_livemode boolean, p_owed_cents bigint, p_currency text)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_email text := lower(btrim(p_email));
--     v_owner uuid;
--     v_to text;
--     v_at timestamptz;
--     v_closing timestamptz;
--     v_seat uuid;
--     v_credit jsonb;
--     v_owed bigint;
--     v_currency text;
--     v_since timestamptz;
--     v_offers integer;
--     v_before uuid[];
--     v_ended uuid[];
--     v_last public.place_owner_changes;
--   begin
--     if p_action is null or p_action not in ('offer', 'cancel', 'accept', 'decline') or p_livemode is null then
--       raise exception 'place_transfer: bad call (%)', p_action;
--     end if;
--     perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
--     v_owner := internal.place_owner(p_place_id);
--     select h.move_to_email, h.move_at, h.closing_at into v_to, v_at, v_closing
--       from public.place_handovers h where h.place_id = p_place_id and h.owner_id = v_owner;
--     if v_owner is null or (p_action in ('offer', 'cancel') and v_owner <> p_actor) then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--
--     if p_action = 'offer' then
--       if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
--         return jsonb_build_object('ok', false, 'code', 'bad_email');
--       end if;
--       if exists (select 1 from auth.users u where u.id = v_owner and lower(u.email) = v_email) then
--         return jsonb_build_object('ok', false, 'code', 'yourself');
--       end if;
--       if v_closing is not null then
--         return jsonb_build_object('ok', false, 'code', 'closing');
--       end if;
--       v_credit := internal.place_guest_credit(p_place_id, p_livemode);
--       if (v_credit ->> 'owed_cents')::bigint > 0 or v_credit ->> 'in_flight' is not null
--          or coalesce(v_credit ->> 'status', '') in ('payment_due', 'in_collection', 'clearing') then
--         return jsonb_build_object('ok', false, 'code', 'credit',
--                                   'owed_cents', (v_credit ->> 'owed_cents')::bigint, 'currency', v_credit ->> 'currency');
--       end if;
--       -- At most ten offers of one owner's places in 24 hours; two offers of
--       -- one owner wait on each other here.
--       insert into public.place_transfer_counts (owner_id) values (v_owner) on conflict (owner_id) do nothing;
--       select since, offers into v_since, v_offers from public.place_transfer_counts where owner_id = v_owner for update;
--       if v_since <= now() - interval '24 hours' then
--         v_since := now();
--         v_offers := 0;
--       end if;
--       if v_offers >= 10 then
--         return jsonb_build_object('ok', false, 'code', 'too_many');
--       end if;
--       update public.place_transfer_counts set since = v_since, offers = v_offers + 1 where owner_id = v_owner;
--       insert into public.place_handovers (place_id, owner_id, move_to_email, move_at)
--       values (p_place_id, v_owner, v_email, now())
--       on conflict (place_id) do update set owner_id = excluded.owner_id, move_to_email = excluded.move_to_email, move_at = excluded.move_at;
--       return jsonb_build_object('ok', true, 'code', 'ok');
--     end if;
--     if p_action = 'cancel' then
--       delete from public.place_handovers where place_id = p_place_id and closing_at is null;
--       return jsonb_build_object('ok', true, 'code', 'ok', 'to', v_to);
--     end if;
--
--     -- The answer did not arrive and they press Accept again: it is theirs.
--     if p_action = 'accept' and p_actor = v_owner then
--       select * into v_last from public.place_owner_changes
--        where place_id = p_place_id order by created_at desc, id desc limit 1;
--       if found and v_last.to_owner = p_actor and v_last.via = 'move' then
--         return jsonb_build_object('ok', true, 'code', 'ok', 'already', true, 'from', v_last.from_owner, 'to', p_actor,
--                                   'owed_cents', v_last.owed_cents, 'currency', v_last.currency, 'ended', '[]'::jsonb);
--       end if;
--     end if;
--     if v_to is null or v_to is distinct from v_email or p_actor = v_owner or v_closing is not null then
--       return jsonb_build_object('ok', false, 'code', 'no_offer');
--     end if;
--     if v_at <= now() - interval '30 days' then
--       return jsonb_build_object('ok', false, 'code', 'expired');
--     end if;
--     if p_action = 'decline' then
--       delete from public.place_handovers where place_id = p_place_id;
--       return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner);
--     end if;
--
--     if v_at > now() - interval '24 hours' then
--       return jsonb_build_object('ok', false, 'code', 'too_soon', 'opens_at', v_at + interval '24 hours');
--     end if;
--     if not exists (select 1 from public.consumers where id = p_actor) then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     -- The sale lock: no credit is sold between the amount read here and the
--     -- change of owner (place_close takes it the same way).
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     v_credit := internal.place_guest_credit(p_place_id, p_livemode);
--     if v_credit ->> 'in_flight' is not null then
--       return jsonb_build_object('ok', false, 'code', 'in_flight');
--     end if;
--     if (v_credit ->> 'account')::boolean then
--       v_owed := (v_credit ->> 'owed_cents')::bigint;
--       v_currency := v_credit ->> 'currency';
--     end if;
--     if p_owed_cents is not null
--        and (coalesce(v_owed, 0) > p_owed_cents
--             or (coalesce(v_owed, 0) > 0 and lower(coalesce(p_currency, '')) is distinct from v_currency)) then
--       return jsonb_build_object('ok', false, 'code', 'changed', 'owed_cents', coalesce(v_owed, 0), 'currency', v_currency);
--     end if;
--
--     perform internal.place_asks_end(p_place_id);
--     select id into v_seat from public.place_members
--      where place_id = p_place_id and consumer_id = p_actor and revoked_at is null;
--     select coalesce(array_agg(m.consumer_id order by m.consumer_id), '{}') into v_before from public.place_members m
--      where m.place_id = p_place_id and m.revoked_at is null and m.expires_at > now()
--        and m.consumer_id <> p_actor and m.consumer_id <> v_owner;
--     -- The old owner first: a place has one owner seat (place_members_one_owner).
--     update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
--      where place_id = p_place_id and revoked_at is null and consumer_id <> p_actor;
--     if v_seat is not null then
--       update public.place_members set role = 'owner', expires_at = 'infinity'::timestamptz, updated_at = now()
--        where id = v_seat;
--     else
--       insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
--       values (p_place_id, p_actor, 'invite', 'infinity'::timestamptz, 'owner', 'Transferred by its owner');
--     end if;
--     v_ended := v_before;
--     insert into public.place_owner_changes (place_id, from_owner, to_owner, via, owed_cents, currency, livemode, actor_id)
--     values (p_place_id, v_owner, p_actor, 'move', v_owed, case when v_owed is null then null else v_currency end, p_livemode, p_actor);
--     return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner, 'to', p_actor,
--                               'owed_cents', v_owed, 'currency', case when v_owed is null then null else v_currency end,
--                               'ended', to_jsonb(v_ended));
--   end;
--   $function$;
--
--   === place_transfer_owner(uuid,uuid,uuid,text,boolean)
--
--   CREATE OR REPLACE FUNCTION public.place_transfer_owner(p_place_id uuid, p_to_manager_id uuid, p_actor uuid, p_by text, p_livemode boolean)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_owner uuid;
--     v_to uuid;
--     v_role text;
--     v_credit jsonb;
--     v_owed bigint;
--     v_currency text;
--     v_before uuid[];
--     v_ended uuid[];
--     v_last public.place_owner_changes;
--   begin
--     if p_actor is null or p_livemode is null then
--       raise exception 'place_transfer_owner: bad call';
--     end if;
--     perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
--     select consumer_id, role into v_to, v_role from public.place_members
--      where id = p_to_manager_id and place_id = p_place_id and revoked_at is null and expires_at > now();
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'not_an_editor');
--     end if;
--     -- The answer did not arrive and staff press it again.
--     if v_role = 'owner' then
--       select * into v_last from public.place_owner_changes
--        where place_id = p_place_id order by created_at desc, id desc limit 1;
--       if found and v_last.to_owner = v_to and v_last.via = 'staff' then
--         return jsonb_build_object('ok', true, 'code', 'ok', 'already', true, 'from', v_last.from_owner, 'to', v_to,
--                                   'owed_cents', v_last.owed_cents, 'currency', v_last.currency, 'ended', '[]'::jsonb);
--       end if;
--       return jsonb_build_object('ok', false, 'code', 'not_an_editor');
--     end if;
--
--     -- The sale lock, as a move takes it: no credit is sold
--     -- between the amount read here and the change of owner.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     v_credit := internal.place_guest_credit(p_place_id, p_livemode);
--     if v_credit ->> 'in_flight' is not null then
--       return jsonb_build_object('ok', false, 'code', 'in_flight');
--     end if;
--     if (v_credit ->> 'account')::boolean then
--       v_owed := (v_credit ->> 'owed_cents')::bigint;
--       v_currency := v_credit ->> 'currency';
--     end if;
--
--     v_owner := internal.place_owner(p_place_id);
--     perform internal.place_asks_end(p_place_id);
--     select coalesce(array_agg(m.consumer_id order by m.consumer_id), '{}') into v_before from public.place_members m
--      where m.place_id = p_place_id and m.revoked_at is null and m.expires_at > now()
--        and m.consumer_id <> v_to and m.consumer_id is distinct from v_owner;
--     -- The old owner first: a place has one owner seat (place_members_one_owner).
--     -- A pending offer and a Closing go with the old row.
--     update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
--      where place_id = p_place_id and revoked_at is null and id <> p_to_manager_id;
--     update public.place_members set role = 'owner', expires_at = 'infinity'::timestamptz, updated_at = now()
--      where id = p_to_manager_id;
--     v_ended := v_before;
--     insert into public.place_owner_changes (place_id, from_owner, to_owner, via, owed_cents, currency, livemode, actor_id)
--     values (p_place_id, v_owner, v_to, 'staff', v_owed, v_currency, p_livemode, p_actor);
--     return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner, 'to', v_to,
--                               'owed_cents', v_owed, 'currency', v_currency, 'ended', to_jsonb(v_ended));
--   end;
--   $function$;
--
--   === special_advance_record(uuid,boolean,bigint,bigint,text,uuid,text)
--
--   CREATE OR REPLACE FUNCTION public.special_advance_record(p_place_id uuid, p_livemode boolean, p_paid_cents bigint, p_face_cents bigint, p_paid_reference text, p_admin uuid, p_payee_stripe_account_id text DEFAULT NULL::text)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_reference text := nullif(btrim(coalesce(p_paid_reference, '')), '');
--     v_payee text := nullif(btrim(coalesce(p_payee_stripe_account_id, '')), '');
--     v_face bigint := coalesce(p_face_cents, p_paid_cents * 2);
--     v_currency text;
--     v_account uuid;
--     v_limit bigint;
--     v_total_limit bigint;
--     v_outstanding bigint;
--     v_line_currency text;
--     v_dup uuid;
--     v_max bigint;
--     u record;
--     y record;
--     v_id uuid;
--   begin
--     if p_place_id is null or p_livemode is null or p_admin is null then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if p_paid_cents is null or p_paid_cents <= 0 or p_paid_cents > 100000000000
--        or v_face < p_paid_cents or v_face > 100000000000 then
--       return jsonb_build_object('ok', false, 'code', 'bad_amount');
--     end if;
--     if v_reference is null or length(v_reference) > 200 then
--       return jsonb_build_object('ok', false, 'code', 'reference_required');
--     end if;
--     -- Who was paid is said by the admin who read it, never assumed here.
--     if v_payee is null then
--       return jsonb_build_object('ok', false, 'code', 'payee_required');
--     end if;
--     select lower(currency) into v_currency from public.places where id = p_place_id;
--     if v_currency is null then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     -- The place's money lock: no sale and no other advance moves the sums below.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     v_account := internal.commerce_account_open_id(p_place_id);
--     if v_account is null then
--       return jsonb_build_object('ok', false, 'code', 'no_account');
--     end if;
--     -- One payee: the place's own Stripe account in this mode, confirmed by its
--     -- owner, and the one the admin read.
--     select * into y from internal.special_payee(p_place_id, p_livemode);
--     if y.stop is not null then
--       return jsonb_build_object('ok', false, 'code', y.stop);
--     end if;
--     if y.stripe_account_id <> v_payee then
--       return jsonb_build_object('ok', false, 'code', 'payee_mismatch', 'payee_stripe_account_id', y.stripe_account_id);
--     end if;
--     -- The mode is the special line's: an advance exists only under a live
--     -- special line of that mode, in the place's currency.
--     v_limit := coalesce(public.place_special_limit(p_place_id, p_livemode), 0);
--     if v_limit <= 0 then
--       select l.currency into v_line_currency
--         from public.place_credit_lines l
--        where l.commerce_account_id = v_account and l.livemode = p_livemode and l.kind = 'special'
--          and l.status = 'approved' and l.accepted_at is not null and l.ended_at is null
--          and l.currency <> v_currency
--        order by l.signed_at, l.id
--        limit 1;
--       if v_line_currency is not null then
--         return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
--                                   'line_currency', v_line_currency, 'place_currency', v_currency);
--       end if;
--       return jsonb_build_object('ok', false, 'code', 'no_special_line');
--     end if;
--     select a.id into v_dup from public.special_advances a
--      where a.place_id = p_place_id and a.livemode = p_livemode and a.paid_reference = v_reference;
--     if v_dup is not null then
--       return jsonb_build_object('ok', false, 'code', 'duplicate_reference', 'advance_id', v_dup);
--     end if;
--     -- What the Special capacity already carries, plus this face, never passes
--     -- the live special limit; and everything the place owes plus this face
--     -- never passes the two limits together (the summed check).
--     select * into u from internal.special_use(v_account, v_currency, p_livemode);
--     v_total_limit := coalesce(public.place_credit_limit(p_place_id, p_livemode), 0) + v_limit;
--     v_outstanding := public.wallet_place_outstanding(p_place_id, v_currency, p_livemode);
--     v_max := greatest(least(v_limit - u.linked_owed_cents - u.in_flight_cents - u.open_face_cents,
--                             v_total_limit - v_outstanding), 0);
--     if v_face > v_max then
--       return jsonb_build_object('ok', false, 'code', 'special_limit_exceeded',
--         'limit_cents', v_limit, 'linked_owed_cents', u.linked_owed_cents, 'in_flight_cents', u.in_flight_cents,
--         'open_face_cents', u.open_face_cents, 'requested_face_cents', v_face, 'max_face_cents', v_max,
--         'outstanding_cents', v_outstanding, 'total_limit_cents', v_total_limit);
--     end if;
--     begin
--       -- created_at is the clock's, not the transaction's: "the oldest advance"
--       -- is the one recorded first, even for two recorded in one transaction.
--       -- payee_owner_id is the trigger's: it reads the account again.
--       insert into public.special_advances (place_id, commerce_account_id, livemode, paid_cents, face_cents, currency,
--                                            paid_reference, status, created_by, created_at, payee_stripe_account_id)
--       values (p_place_id, v_account, p_livemode, p_paid_cents, v_face, v_currency, v_reference,
--               internal.special_status_fit(v_face, 0, v_currency), p_admin, clock_timestamp(), v_payee)
--       returning id into v_id;
--     exception when unique_violation then
--       return jsonb_build_object('ok', false, 'code', 'duplicate_reference');
--     end;
--     -- The audit row names the advance, its amounts and its payee, never the reference.
--     insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
--     values ('create', 'succeeded', p_place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-advance-record',
--       jsonb_build_object('special_advance_id', v_id, 'action', 'record', 'livemode', p_livemode,
--                          'paid_cents', p_paid_cents, 'face_cents', v_face, 'currency', v_currency,
--                          'payee_stripe_account_id', v_payee));
--     return jsonb_build_object('ok', true, 'advance_id', v_id, 'place_id', p_place_id, 'livemode', p_livemode,
--       'paid_cents', p_paid_cents, 'face_cents', v_face, 'currency', v_currency,
--       'payee_stripe_account_id', v_payee,
--       'status', (select a.status from public.special_advances a where a.id = v_id),
--       'limit_cents', v_limit, 'max_face_cents', v_max - v_face);
--   end;
--   $function$;
--
--   === special_advance_set_status(uuid,text,text,uuid)
--
--   CREATE OR REPLACE FUNCTION public.special_advance_set_status(p_advance_id uuid, p_action text, p_reason text, p_admin uuid)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
--     v_place uuid;
--     a public.special_advances;
--     v_status text;
--   begin
--     if p_advance_id is null or p_admin is null or p_action is null or p_action not in ('pause', 'resume', 'close') then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if length(v_reason) > 500 then
--       return jsonb_build_object('ok', false, 'code', 'bad_request');
--     end if;
--     if p_action = 'close' and v_reason is null then
--       return jsonb_build_object('ok', false, 'code', 'reason_required');
--     end if;
--     select x.place_id into v_place from public.special_advances x where x.id = p_advance_id;
--     if v_place is null then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     -- The place's money lock, then the advance row: the order a sale takes.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
--     select * into a from public.special_advances where id = p_advance_id for update;
--     if a.status = 'closed' then
--       if p_action = 'close' then
--         return jsonb_build_object('ok', true, 'already', true, 'advance_id', a.id, 'status', a.status,
--                                   'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
--       end if;
--       return jsonb_build_object('ok', false, 'code', 'advance_closed');
--     end if;
--     if p_action = 'pause' then
--       if a.status = 'paused' then
--         return jsonb_build_object('ok', true, 'already', true, 'advance_id', a.id, 'status', a.status,
--                                   'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
--       end if;
--       v_status := 'paused';
--     elsif p_action = 'resume' then
--       if a.status <> 'paused' then
--         return jsonb_build_object('ok', false, 'code', 'not_paused', 'status', a.status);
--       end if;
--       v_status := internal.special_status_fit(a.face_cents, a.sold_cents, a.currency);
--     else
--       v_status := 'closed';
--     end if;
--     -- A purchase still being paid keeps its credit: closing or pausing moves no
--     -- sold_cents. If it is paid, the credit stands; if it fails, a paused
--     -- advance takes it back and a closed one does not.
--     update public.special_advances
--        set status = v_status,
--            closed_reason = case when v_status = 'closed' then v_reason end,
--            closed_at = case when v_status = 'closed' then now() end,
--            closed_by = case when v_status = 'closed' then p_admin end,
--            updated_at = now()
--      where id = a.id;
--     insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
--     values ('update', 'succeeded', a.place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-advance-status',
--       jsonb_build_object('special_advance_id', a.id, 'action', p_action, 'status_before', a.status, 'status_after', v_status,
--                          'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0), 'reason', v_reason));
--     return jsonb_build_object('ok', true, 'already', false, 'advance_id', a.id, 'place_id', a.place_id, 'status', v_status,
--                               'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
--   end;
--   $function$;
--
--   === wallet_bid_accept_open(uuid,uuid,text)
--
--   CREATE OR REPLACE FUNCTION public.wallet_bid_accept_open(p_bid_id uuid, p_place_id uuid, p_stripe_account_id text)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v public.wallet_bids;
--     v_now timestamptz := now();
--     v_bps integer;
--     v_bonus integer;
--     v_fee integer;
--     v_open jsonb;
--     v_purchase uuid;
--     v_request uuid;
--     v_answer text;
--     v_sent boolean;
--   begin
--     if p_stripe_account_id is null or p_stripe_account_id !~ '^acct_' then
--       return jsonb_build_object('ok', false, 'code', 'no_account');
--     end if;
--     select * into v from public.wallet_bids where id = p_bid_id for update;
--     if found then
--       select true, bp.answer into v_sent, v_answer
--         from public.wallet_bid_places bp where bp.bid_id = p_bid_id and bp.place_id = p_place_id;
--     end if;
--     if not coalesce(v_sent, false) then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     if v.status in ('accepting', 'accepted') then
--       if v.accepted_place_id = p_place_id then
--         return jsonb_build_object('ok', true, 'replay', true, 'status', v.status, 'purchase_id', v.purchase_id,
--                                   'bonus_bps', v.accepted_bonus_bps, 'bonus_cents', v.bonus_cents,
--                                   'amount_cents', v.amount_cents, 'currency', v.currency, 'consumer_id', v.consumer_id,
--                                   'card_pm_id', v.card_pm_id, 'livemode', v.livemode);
--       end if;
--       return jsonb_build_object('ok', false, 'code', 'taken');
--     end if;
--     if v.status = 'live' and v.expires_at <= v_now then
--       update public.wallet_bids set status = 'expired', ended_at = v_now, updated_at = v_now where id = v.id;
--       return jsonb_build_object('ok', false, 'code', 'expired');
--     end if;
--     if v.status <> 'live' then
--       return jsonb_build_object('ok', false, 'code', v.status);
--     end if;
--     -- MESITA-7662: Not now is final for this bid, and so is a card the bank
--     -- refused at this place: the same card is not charged here twice.
--     if v_answer = 'not_now' then
--       return jsonb_build_object('ok', false, 'code', 'passed');
--     end if;
--     if v_answer = 'card_declined' then
--       return jsonb_build_object('ok', false, 'code', 'card_declined');
--     end if;
--     if v.consumer_id is null then
--       return jsonb_build_object('ok', false, 'code', 'cancelled');
--     end if;
--     -- MESITA-6773: bids are on in pesos and dollars only, and the place takes
--     -- the bid's own currency.
--     if v.currency not in ('mxn', 'usd')
--        or not exists (select 1 from public.places where id = p_place_id and status = 'active' and lower(currency) = v.currency) then
--       return jsonb_build_object('ok', false, 'code', 'currency_mismatch');
--     end if;
--     -- MESITA-6588: the place's closure and voucher switches, read under the
--     -- bid's lock before any purchase opens: a closed place, one whose vouchers
--     -- Mesita stopped, or one whose owner switched card payments off cannot
--     -- accept (no guest card is charged for credit there). The place's purchase
--     -- lock first, the one admin_close_place takes before it writes closed_at
--     -- (wallet_open_purchase takes it again below; it is re-entrant): a close in
--     -- flight commits before this read, so the read sees it.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
--     if not exists (
--       select 1 from public.places p
--         left join public.place_settings s on s.place_id = p.id
--        where p.id = p_place_id and p.closed_at is null
--          and not coalesce(s.admin_vouchers_off, false)
--          and coalesce(s.stripe_payments, true)) then
--       return jsonb_build_object('ok', false, 'code', 'place_off');
--     end if;
--
--     -- The bid's own bonus: fixed for a bid of MESITA-7662 (decay 0), the
--     -- falling number now for one sent before it.
--     v_bps := public.wallet_bid_bonus_bps(v.created_at, v.start_bps, v.floor_bps, v.decay_bps_per_min, v_now);
--     -- The bonus in whole units of the bid's currency, rounded down: whole
--     -- pesos or whole dollars, both counted in hundredths.
--     -- bid-amounts.ts bidBonusCents is the twin.
--     v_bonus := (floor(v.amount_cents::numeric * v_bps / 10000 / 100) * 100)::integer;
--     -- Mesita's 5% of the price, the one rate for every sale (MESITA-7647;
--     -- money.ts MESITA_FEE_BPS_BID is the twin). Stored on the row and taken by
--     -- the bid's charge when money_config.collect_fee is on (MESITA-6768).
--     v_fee := floor(v.amount_cents::numeric * 500 / 10000)::integer;
--
--     -- MESITA-6591: the first Accept's purchase carries the bid's id as its
--     -- request_id, as before. A bid back to live after a refused Accept already
--     -- has that row, failed: the next Accept, by another place, opens a fresh
--     -- row under a new request_id (wallet_purchases_request_idx would answer
--     -- `duplicate`).
--     v_request := case
--       when exists (select 1 from public.wallet_purchases where consumer_id = v.consumer_id and request_id = v.id)
--         then gen_random_uuid()
--       else v.id
--     end;
--
--     v_open := public.wallet_open_purchase(
--       jsonb_build_object('consumer_id', v.consumer_id, 'place_id', p_place_id, 'amount_cents', v.amount_cents,
--                          'currency', v.currency, 'livemode', v.livemode, 'stripe_account_id', p_stripe_account_id,
--                          'voucher', 'bid', 'bonus_cents', v_bonus, 'application_fee_cents', v_fee,
--                          'request_id', v_request, 'pay_source', 'card', 'pay_window_minutes', 10),
--       '[]'::jsonb, null);
--     if not coalesce((v_open ->> 'ok')::boolean, false) then
--       return jsonb_build_object('ok', false, 'code',
--         -- guest_cap (MESITA-7247): the guest would pass their own credit limit.
--         -- The 5% fee rewrite (MESITA-7647) had dropped it; it is back.
--         case when v_open ->> 'code' in ('place_cap', 'guest_cap') then v_open ->> 'code' else 'in_progress' end);
--     end if;
--     v_purchase := (v_open ->> 'purchase_id')::uuid;
--
--     update public.wallet_bids
--        set status = 'accepting', accepted_place_id = p_place_id, accepted_at = v_now, accepted_bonus_bps = v_bps,
--            bonus_cents = v_bonus, purchase_id = v_purchase, updated_at = v_now
--      where id = v.id;
--     return jsonb_build_object('ok', true, 'status', 'accepting', 'purchase_id', v_purchase, 'bonus_bps', v_bps,
--                               'bonus_cents', v_bonus, 'amount_cents', v.amount_cents, 'currency', v.currency,
--                               'consumer_id', v.consumer_id, 'card_pm_id', v.card_pm_id, 'livemode', v.livemode);
--   end;
--   $function$;
--
--   === wallet_claim_gift(text,uuid,boolean)
--
--   CREATE OR REPLACE FUNCTION public.wallet_claim_gift(p_token_hash text, p_recipient_id uuid, p_livemode boolean)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v public.wallet_gifts;
--   begin
--     if p_recipient_id is null or p_token_hash is null then
--       raise exception 'wallet_claim_gift: recipient and token_hash are required';
--     end if;
--
--     select * into v from public.wallet_gifts where token_hash = p_token_hash for update;
--     if not found or v.livemode <> p_livemode then
--       return jsonb_build_object('ok', false, 'code', 'gone');
--     end if;
--     if v.status = 'claimed' then
--       if v.recipient_id = p_recipient_id then
--         return jsonb_build_object('ok', true, 'outcome', 'already_claimed', 'gift_id', v.id, 'place_id', v.place_id,
--           'amount_cents', v.amount_cents, 'currency', v.currency, 'claimed_at', v.claimed_at);
--       end if;
--       return jsonb_build_object('ok', false, 'code', 'claimed');
--     end if;
--     if v.status = 'taken_back' then
--       return jsonb_build_object('ok', false, 'code', 'taken_back');
--     end if;
--     if v.sender_id = p_recipient_id then
--       return jsonb_build_object('ok', false, 'code', 'own_gift');
--     end if;
--
--     -- MESITA-7123: a gift of a Commerce account that is not open gives nothing.
--     if v.commerce_account_id is distinct from internal.commerce_account_open_id(v.place_id) then
--       return jsonb_build_object('ok', false, 'code', 'gone');
--     end if;
--
--     perform public.wallet_lock(p_recipient_id, v.place_id);
--     -- MESITA-7247: a gift past the guest's limit here stays open. Read under
--     -- the place's money lock, the one a buy takes, so both cannot pass.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v.place_id::text, 0));
--     declare
--       g record;
--     begin
--       select * into g from public.guest_credit_room(p_recipient_id, v.place_id, v.currency, v.livemode);
--       if g.limit_cents is null or g.held_cents + v.amount_cents > g.limit_cents then
--         return jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', g.held_cents, 'limit_cents', g.limit_cents,
--           'currency', v.currency);
--       end if;
--     end;
--
--     insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
--     values (p_recipient_id, v.place_id, 'gift_in', v.amount_cents, v.currency, v.id, v.livemode, now());
--
--     update public.wallet_gifts
--        set status = 'claimed', recipient_id = p_recipient_id, claimed_at = now()
--      where id = v.id
--     returning * into v;
--
--     return jsonb_build_object('ok', true, 'outcome', 'claimed', 'gift_id', v.id, 'place_id', v.place_id,
--       'amount_cents', v.amount_cents, 'currency', v.currency, 'claimed_at', v.claimed_at);
--   end;
--   $function$;
--
--   === wallet_credit_purchase(uuid,text,timestamp with time zone,timestamp with time zone)
--
--   CREATE OR REPLACE FUNCTION public.wallet_credit_purchase(p_purchase_id uuid, p_payment_intent text, p_available_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_bonus_available_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v public.wallet_purchases;
--     v_kind text;
--     v_at timestamptz := coalesce(p_available_at, now());
--     -- A Postgres default cannot name another parameter: worked out here, so a
--     -- caller that leaves the bonus time out never gets the bonus early.
--     v_bonus_at timestamptz := coalesce(p_bonus_available_at,
--                                        greatest(coalesce(p_available_at, now()), now() + interval '3 hours'));
--     v_notification uuid;
--   begin
--     select * into v from public.wallet_purchases where id = p_purchase_id for update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'not_found');
--     end if;
--     -- MESITA-6205: needs_review on a row never paid (the cron gave up on it,
--     -- paid_at null, nothing uncovered) is a payment that arrived late: it is
--     -- credited like an open one. already_paid is only for a row that was paid.
--     if v.status in ('paid', 'refunded', 'partly_refunded')
--        or (v.status = 'needs_review' and (v.paid_at is not null or v.uncovered_cents <> 0)) then
--       return jsonb_build_object('ok', true, 'outcome', 'already_paid');
--     end if;
--     perform public.wallet_lock(v.consumer_id, v.place_id);
--
--     -- MESITA-7718: a Special purchase whose credit went back to its advance
--     -- (it failed or expired) and is paid after all takes that credit from the
--     -- same advance again, even past its face: the money is taken, so the credit
--     -- is never refused. The advance stops selling once a special_small no
--     -- longer fits; cron-wallet-reconcile reports the amount over the face. A
--     -- closed advance counts it too and stays closed. Under the place's money
--     -- lock, then the advance row.
--     if v.special_advance_id is not null and v.given_back_cents > 0 then
--       perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v.place_id::text, 0));
--       update public.special_advances
--          set sold_cents = sold_cents + v.given_back_cents,
--              status = case when status in ('selling', 'sold_out')
--                            then internal.special_status_fit(face_cents, sold_cents + v.given_back_cents, currency) else status end,
--              updated_at = now()
--        where id = v.special_advance_id;
--     end if;
--
--     update public.wallet_purchases
--        set status = 'paid', paid_at = now(), updated_at = now(),
--            stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
--            -- MESITA-7718: the credit is the purchase's again; and a Special
--            -- purchase paid without the application-fee mark owes Mesita's share.
--            given_back_cents = 0,
--            share_owed_cents = case when special_advance_id is not null and fee_collected is distinct from 'application_fee'
--                                    then application_fee_cents else share_owed_cents end
--      where id = p_purchase_id;
--
--     v_kind := case when v.voucher is null then 'prepay' else 'voucher' end;
--     -- MESITA-5145: what the guest paid is spendable at once; the bonus lands
--     -- at its own time (3 hours after the charge).
--     insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
--     values (v.consumer_id, v.place_id, v_kind, v.amount_cents, v.currency, v.id, v.livemode, v_at);
--     if v.bonus_cents > 0 then
--       insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
--       values (v.consumer_id, v.place_id, 'bonus', v.bonus_cents, v.currency, v.id, v.livemode, v_bonus_at);
--     end if;
--
--     -- MESITA-5757: the guest is told, once per purchase, whoever credits it.
--     -- A courtesy row never undoes the money: a failure is a warning, and the
--     -- credit stands.
--     begin
--       v_notification := public.wallet_notify_purchase_credited(v.id, v_bonus_at);
--     exception when others then
--       raise warning 'wallet_credit_purchase: credit_arrived not written for %: %', v.id, sqlerrm;
--     end;
--
--     return jsonb_strip_nulls(jsonb_build_object(
--       'ok', true, 'outcome', 'credited',
--       'notification_id', v_notification,
--       'consumer_id', v.consumer_id,
--       'place_id', v.place_id));
--   end;
--   $function$;
--
--   === wallet_open_purchase(jsonb,jsonb,bigint)
--
--   CREATE OR REPLACE FUNCTION public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_place uuid := (p_lead ->> 'place_id')::uuid;
--     v_consumer uuid := (p_lead ->> 'consumer_id')::uuid;
--     v_livemode boolean := (p_lead ->> 'livemode')::boolean;
--     v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
--     v_units text[];
--     v_twin uuid;
--     v_credit bigint;
--     v_outstanding bigint;
--     v_account uuid;
--     v_limit bigint;
--     v_total bigint;
--     v_lead uuid;
--     -- MESITA-7718: the Special branch.
--     v_special boolean := internal.voucher_is_special(p_lead ->> 'voucher');
--     v_stop text;
--     v_price bigint;
--     v_bonus bigint;
--     v_share bigint;
--     v_advance public.special_advances;
--     -- Nested so the cast only ever runs on digits (AND promises no order).
--     v_window smallint := case
--       when (p_lead ->> 'pay_window_minutes') ~ '^[0-9]{1,3}$' then
--         case when (p_lead ->> 'pay_window_minutes')::integer between 5 and 120
--              then (p_lead ->> 'pay_window_minutes')::smallint end
--     end;
--     r jsonb;
--   begin
--     -- One buy at a time per place: the checks and the rows below cannot
--     -- interleave with another buy's.
--     perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
--     -- MESITA-7123: the twin, the limit and the signature below are the open
--     -- Commerce account's.
--     v_account := internal.commerce_account_open_id(v_place);
--     -- MESITA-7718: one Special unit per purchase, and never beside another
--     -- voucher. Asked of the request alone, before anything is read.
--     if (v_special and jsonb_array_length(coalesce(p_followers, '[]'::jsonb)) > 0)
--        or exists (select 1 from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x
--                    where internal.voucher_is_special(x ->> 'voucher')) then
--       return jsonb_build_object('ok', false, 'code', 'special_alone', 'field', 'items');
--     end if;
--     -- The same request again: the caller resumes its own row.
--     if exists (select 1 from public.wallet_purchases
--                 where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
--       return jsonb_build_object('ok', false, 'code', 'duplicate');
--     end if;
--     -- MESITA-5848: one open purchase per guest, place and units. The newest
--     -- open twin answers; the caller resumes it.
--     select array_agg(x ->> 'voucher' order by x ->> 'voucher' collate "C") into v_units
--       from jsonb_array_elements(v_rows) x;
--     select l.id into v_twin
--       from public.wallet_purchases l
--      where l.consumer_id = v_consumer
--        and l.commerce_account_id = v_account
--        and l.livemode = v_livemode
--        and l.basket_lead_id is null
--        and exists (select 1 from public.wallet_purchases o
--                     where (o.id = l.id or o.basket_lead_id = l.id)
--                       and (o.status in ('opening', 'open')
--                            -- MESITA-5906: under review and never paid blocks
--                            -- for 24 hours from the purchase, then no more.
--                            or (o.status = 'needs_review' and o.paid_at is null
--                                and o.created_at > now() - interval '24 hours')))
--        and (select array_agg(u.voucher order by u.voucher collate "C") from public.wallet_purchases u
--              where u.id = l.id or u.basket_lead_id = l.id) = v_units
--      order by l.created_at desc, l.id desc
--      limit 1;
--     if v_twin is not null then
--       return jsonb_build_object('ok', false, 'code', 'duplicate', 'purchase_id', v_twin, 'twin', true);
--     end if;
--     select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
--       into v_credit
--       from jsonb_array_elements(v_rows) x;
--     -- Everything the place owes its guests, whatever capacity it was sold under.
--     v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode);
--
--     if v_special then
--       -- MESITA-7718: the Special sale. It reads Special capacity and an
--       -- advance, never the standard limit: p_limit_cents is not read here.
--       -- Nothing is written before the last refusal: a refusal returns, and a
--       -- return commits.
--       if not internal.collect_special_share() then
--         return jsonb_build_object('ok', false, 'code', 'special_off');
--       end if;
--       -- Owner not current, guarantor missing, place closing, then no live
--       -- special line (never one, or its Commerce account ended).
--       v_stop := internal.special_place_stop(v_place, v_livemode);
--       if v_stop is not null then
--         return jsonb_build_object('ok', false, 'code', 'special_unavailable', 'reason', v_stop);
--       end if;
--       -- The bonus and Mesita's share are special_config's, recomputed here: a
--       -- row that disagrees is refused, never repaired.
--       v_price := (p_lead ->> 'amount_cents')::bigint;
--       v_bonus := floor(v_price::numeric * internal.special_config_bps('bonus_bps') / 10000)::bigint;
--       v_share := floor(v_price::numeric * (10000 - internal.special_config_bps('place_share_bps')) / 10000)::bigint;
--       if v_price is null or v_price <= 0 or coalesce((p_lead ->> 'bonus_cents')::bigint, 0) <> v_bonus then
--         return jsonb_build_object('ok', false, 'code', 'share_mismatch', 'field', 'bonus_cents', 'expected_cents', v_bonus);
--       end if;
--       if (p_lead ->> 'application_fee_cents') is null or (p_lead ->> 'application_fee_cents')::bigint <> v_share then
--         return jsonb_build_object('ok', false, 'code', 'share_mismatch', 'field', 'application_fee_cents', 'expected_cents', v_share);
--       end if;
--       -- The oldest selling advance with room for the whole voucher (price and
--       -- bonus). A voucher is never split across two advances.
--       select * into v_advance
--         from public.special_advances a
--        where a.commerce_account_id = v_account
--          and a.livemode = v_livemode
--          and a.currency = p_lead ->> 'currency'
--          and a.status = 'selling'
--          and a.face_cents - a.sold_cents >= v_credit
--        order by a.created_at, a.id
--        limit 1
--          for update;
--       if not found then
--         return jsonb_build_object('ok', false, 'code', 'special_sold_out', 'voucher', p_lead ->> 'voucher',
--           'left_count', coalesce((select sum(greatest(a.face_cents - a.sold_cents, 0) / v_credit)
--                                     from public.special_advances a
--                                    where a.commerce_account_id = v_account and a.livemode = v_livemode
--                                      and a.currency = p_lead ->> 'currency' and a.status = 'selling'), 0)::integer);
--       end if;
--       -- The summed check: Standard and Special capacity together cap
--       -- everything the place owes. The standard check itself is skipped.
--       v_total := coalesce(public.place_credit_limit(v_place, v_livemode), 0) + public.place_special_limit(v_place, v_livemode);
--       if v_outstanding + v_credit > v_total then
--         return jsonb_build_object('ok', false, 'code', 'place_cap');
--       end if;
--     else
--       -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
--       -- a limit before an End cannot pass after it. The caller's value is a
--       -- hint that can only lower it.
--       v_limit := public.place_credit_limit(v_place, v_livemode);
--       -- MESITA-7718: the summed check. Standard and Special capacity together
--       -- cap everything the place owes its guests. With no live special line this
--       -- is the standard limit, so it refuses nothing the line below does not.
--       v_total := v_limit + public.place_special_limit(v_place, v_livemode);
--       if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
--       -- MESITA-7108: a new owner has not signed the Commerce account yet, so the
--       -- place sells no credit (vouchers and bids both open here). Its lines, its
--       -- switches and the credit guests hold stay as they are.
--       if internal.place_closing(v_place) or exists (select 1 from public.loyalty_cards_contracts c
--                   where c.commerce_account_id = v_account and c.ended_at is null and (not c.owner_current or internal.commerce_guarantor_missing(c.id))) then
--         v_limit := 0;
--       end if;
--       -- MESITA-7718: the standard limit is asked of the standard outstanding
--       -- (Special credit takes none of it); the two together of everything owed.
--       if v_limit is null
--          or public.place_standard_outstanding(v_place, p_lead ->> 'currency', v_livemode) + v_credit > v_limit
--          or v_outstanding + v_credit > v_total then
--         return jsonb_build_object('ok', false, 'code', 'place_cap');
--       end if;
--     end if;
--     -- MESITA-7247: and the guest's own limit here, under the same lock. A
--     -- Special voucher counts toward it like any other.
--     declare
--       g record;
--     begin
--       select * into g from public.guest_credit_room(v_consumer, v_place, p_lead ->> 'currency', v_livemode);
--       if g.limit_cents is null or g.held_cents + v_credit > g.limit_cents then
--         return jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', g.held_cents, 'limit_cents', g.limit_cents);
--       end if;
--     end;
--     begin
--       -- MESITA-7718: the advance gives its credit in the same block as the
--       -- rows, so a unique_violation below undoes both.
--       if v_special then
--         update public.special_advances
--            set sold_cents = sold_cents + v_credit,
--                status = internal.special_status_fit(face_cents, sold_cents + v_credit, currency),
--                updated_at = now()
--          where id = v_advance.id;
--       end if;
--       insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
--                                            stripe_account_id, voucher, bonus_cents, application_fee_cents,
--                                            request_id, pay_source, pay_with, origin, pay_window_minutes,
--                                            special_advance_id)
--       values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
--               'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
--               (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
--               (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
--               p_lead ->> 'origin', v_window,
--               case when v_special then v_advance.id end)
--       returning id into v_lead;
--       for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
--         insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
--                                              stripe_account_id, voucher, bonus_cents, application_fee_cents,
--                                              basket_lead_id, pay_source, pay_with, origin, pay_window_minutes)
--         values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
--                 'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
--                 (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
--                 v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window);
--       end loop;
--     exception when unique_violation then
--       -- All or nothing: the block's rows are rolled back. It is the request_id
--       -- of a buy already open: the caller resumes its own row.
--       return jsonb_build_object('ok', false, 'code', 'duplicate');
--     end;
--     return jsonb_build_object('ok', true, 'purchase_id', v_lead);
--   end;
--   $function$;
--
