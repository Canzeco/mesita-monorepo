-- MESITA-8216: place_settings.pay_cards goes.
--
-- It was the owner's switch for paying a bill by card. No card pays a bill
-- (MESITA-8096), it was off at every place on 2026-12-30, and no function has
-- read it since MESITA-8213.
--
-- The Stripe guard stops reading it first, with every other line as production
-- runs it: Mesita Prepayments, Cashback and the vouchers still need a Stripe
-- account that takes cards.
--
-- Rollback: a follow-up migration that adds the column back, default false.

drop trigger if exists place_payment_settings_stripe_guard on public.place_settings;

create or replace function internal.place_payment_settings_stripe_guard()
returns trigger
language plpgsql
security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  turning_on boolean;
begin
  if tg_op = 'INSERT' then
    turning_on := new.prepayments or new.loyalty_cards
               or new.voucher_200 or new.voucher_1000 or new.voucher_5000;
  else
    turning_on := (new.prepayments and not old.prepayments)
               or (new.loyalty_cards and not old.loyalty_cards)
               or (new.voucher_200 and not old.voucher_200)
               or (new.voucher_1000 and not old.voucher_1000)
               or (new.voucher_5000 and not old.voucher_5000);
  end if;
  if turning_on and not exists (
    select 1 from public.place_payment_accounts a
     where a.place_id = new.place_id and a.charges_enabled
  ) then
    raise exception 'needs_stripe: Offers, Mesita Payments and Mesita Prepayments need a Stripe account that takes cards'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

create trigger place_payment_settings_stripe_guard
  before insert or update of prepayments, loyalty_cards, voucher_200, voucher_1000, voucher_5000
  on public.place_settings
  for each row execute function internal.place_payment_settings_stripe_guard();

alter table public.place_settings drop column if exists pay_cards;
