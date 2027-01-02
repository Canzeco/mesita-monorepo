-- MESITA-8243 (Pato, 2027-01-02, asked about the 2 stored Instagram handles:
-- "REMOVE IT"). Guests gave these before Instagram left Mesita (MESITA-8233).
-- Nothing reads them and no other table holds a copy.
--
-- Only rows go. The tables, their columns and functions stay: account
-- deletion still names them. Restaurants' Instagram and profile photos live in
-- other tables and are not touched.
--
-- Pato approved two handles, so this counts again with the table locked and
-- stops whole if it finds more.
--
-- Rollback: none. Deleted rows come back only from a backup.

begin;

set local lock_timeout = '5s';

lock table public.consumer_instagram in access exclusive mode;

do $gate$
begin
  if (select count(*) from public.consumer_instagram) > 2 then
    raise exception 'MESITA-8243: consumer_instagram holds more than the two rows Pato approved; nothing was deleted';
  end if;
end;
$gate$;

delete from public.consumer_instagram;

commit;
