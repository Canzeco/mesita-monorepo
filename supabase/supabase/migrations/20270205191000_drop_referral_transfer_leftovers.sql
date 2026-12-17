-- MESITA-7156: what the Stripe Connect commissions left. MESITA-7132 pays
-- referral commissions with payouts to a bank account and stopped reading or
-- writing any of this; it kept the schema one deploy longer so the functions
-- then running would not break (contract-drops, MESITA-5427). Production held
-- 0 commissions on 2026-12-17, so no row was ever paid by transfer.
--
-- The two readers that still filtered on stripe_transfer_id lose the filter
-- first; then the trigger, checks, index and functions that name the old
-- columns go; then the columns. partner_commissions_clawback_chk keeps only
-- its taken_back_cents part.

create or replace function public.partner_commission_standing(p_livemode boolean, p_partner uuid default null)
 returns table (
   commission_id uuid,
   partner_id uuid,
   currency text,
   kept_cents integer,
   payout_id uuid,
   payable_at timestamptz,
   standing text
 )
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select c.id, c.partner_id, c.currency,
         -- Already sent and disputed: taken off the next payout until the
         -- dispute is won.
         case when s.sent and c.disputed_at is not null then 0 else c.commission_cents - c.taken_back_cents end,
         c.payout_id, a.payable_at,
         case
           when s.sent then 'in_payout'
           when c.commission_cents <= c.taken_back_cents then 'void'
           when c.disputed_at is not null then 'on_hold'
           when c.final_at is null or a.payable_at is null or a.payable_at > now() then 'clearing'
           else 'payable'
         end
    from public.partner_commissions c
    left join public.payouts p on p.id = c.payout_id
    left join public.payout_config cfg on cfg.livemode = c.livemode
   cross join lateral (select coalesce(p.status in ('sending', 'posted'), false) as sent) s
   cross join lateral (select c.available_on + make_interval(days => coalesce(cfg.referral_wait_days, 0)) as payable_at) a
   where c.livemode = p_livemode
     and (p_partner is null or c.partner_id = p_partner);
$function$;

create or replace function public.partner_commissions_to_step(p_livemode boolean, p_limit integer)
 returns setof public.partner_commissions
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select c.*
    from public.partner_commissions c
   where c.livemode = p_livemode
     and c.commission_cents > c.taken_back_cents
     and (c.final_at is null or c.available_on is null
          -- A dispute takes weeks: its answer normally comes by event.
          or (c.disputed_at is not null and c.updated_at < now() - interval '1 hour'))
   -- Every step writes updated_at, so a row that waits goes to the back.
   order by c.updated_at, c.id
   limit greatest(coalesce(p_limit, 100), 1);
$function$;

drop trigger if exists partner_commissions_take_back_open_since on public.partner_commissions;
drop function if exists internal.partner_commissions_take_back_open_since();

drop function if exists public.partner_commission_net(uuid);
drop function if exists public.partner_commission_unnet(uuid);
drop function if exists public.partner_commission_take_backs_open(boolean, integer);
drop function if exists public.partner_commission_status_after(text, integer, integer, integer, integer, integer);

alter table public.partner_commissions drop constraint if exists partner_commissions_transferred_has_transfer_chk;
alter table public.partner_commissions drop constraint if exists partner_commissions_status_check;
alter table public.partner_commissions drop constraint if exists partner_commissions_clawback_chk;
alter table public.partner_commissions add constraint partner_commissions_clawback_chk
  check (taken_back_cents >= 0 and taken_back_cents <= commission_cents);
drop index if exists public.partner_commissions_owed_idx;
drop index if exists public.partner_commissions_take_back_open_idx;

-- contract-drop-ok: unused partner_commissions.status: no function selects or writes it since MESITA-7132 (COMMISSION_COLUMNS, admin.ts and reads.ts name their columns; the other hits are other tables' status)
alter table public.partner_commissions
  drop column if exists status,
  drop column if exists stripe_transfer_id,
  drop column if exists transferred_at,
  drop column if exists reversed_at,
  drop column if exists reversed_cents,
  drop column if exists owed_back_cents,
  drop column if exists recovered_cents,
  drop column if exists netted_cents,
  drop column if exists netted_from,
  drop column if exists working_until,
  drop column if exists take_back_open_since;

-- The partner's Stripe connected account: referrers are paid in their bank
-- (payees), never through Connect.
alter table public.partners
  drop column if exists stripe_account_id,
  drop column if exists stripe_livemode,
  drop column if exists payouts_ready;
