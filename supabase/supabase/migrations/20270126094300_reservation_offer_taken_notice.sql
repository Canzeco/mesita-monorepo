-- MESITA-5918: the guest's pick of one of the place's offered times owes the
-- place one notice call (a1 says which time the guest took and that the other
-- times can be released). It rides the notice leg as a fourth subkind,
-- 'offer_taken'. Additive: the check only widens, every existing row passes.

alter table public.reservation_calls
  drop constraint if exists reservation_calls_subkind_check;

alter table public.reservation_calls
  add constraint reservation_calls_subkind_check check (
    subkind is null
    or subkind = any (array['place_cancel', 'guest_cancel', 'change_declined', 'offer_taken'])
  );
