-- MESITA-6740: Referral codes the guest chooses, 3 to 6 letters. Pato,
-- 2026-12-11: "try only 3-6 letters code unique codes (no spaces, only
-- letters) ... enable users to generate own codes and write them and check if
-- those already exist".
--
-- Four checks allowed 4 to 15 capitals and digits: partner_codes.code,
-- place_partner_codes.code, and partner_code on place_creation_payments and
-- premier_refill_purchases. A chosen code can now be 3 letters
-- (consumer-partner-code-create, _shared/partners/code.ts chosenPartnerCode),
-- so each allows 3 to 15. Older codes (4 to 15 letters and digits) keep
-- working; nothing stored changes.
--
-- Rollback: put the old check back once no 3-letter code is stored.

alter table public.partner_codes drop constraint if exists partner_codes_code_check;
alter table public.partner_codes
  add constraint partner_codes_code_check check (code ~ '^[A-Z0-9]{3,15}$');

alter table public.place_partner_codes drop constraint if exists place_partner_codes_code_check;
alter table public.place_partner_codes
  add constraint place_partner_codes_code_check check (code ~ '^[A-Z0-9]{3,15}$');

alter table public.place_creation_payments drop constraint if exists place_creation_payments_partner_code_check;
alter table public.place_creation_payments
  add constraint place_creation_payments_partner_code_check
    check (partner_code is null or partner_code ~ '^[A-Z0-9]{3,15}$');

alter table public.premier_refill_purchases drop constraint if exists premier_refill_purchases_partner_code_check;
alter table public.premier_refill_purchases
  add constraint premier_refill_purchases_partner_code_check
    check (partner_code is null or partner_code ~ '^[A-Z0-9]{3,15}$');

comment on column public.partner_codes.code is
  'The code as stored: 3 to 15 capitals and digits, unique across Mesita for ever. Chosen by the partner since MESITA-6740 (3 to 6 letters); older codes were drawn (8 symbols) or typed (4 to 15).';
