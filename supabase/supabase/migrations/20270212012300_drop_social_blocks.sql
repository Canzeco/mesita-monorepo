-- MESITA-8245 (Pato, 2027-01-02, on MESITA-8239, the stored Social data:
-- "REMOVE IT"): step two of two. social_blocks, who blocked whom while Social
-- existed, goes. Step one (20270212012200, MESITA-8244) is live, so closing an
-- account no longer clears it and no function on main reads or writes it.
--
-- It was empty on 2027-01-02. This counts again, with the table locked, and
-- stops whole if it finds a row: someone would still be blocking.
--
-- consumer-person-block, retired in MESITA-8234, answers an error until the
-- cleanup deletes it. No app calls it.
--
-- Rollback: the shape is in git (docs/future/social.md); there is no data.

begin;

set local lock_timeout = '5s';

lock table public.social_blocks in access exclusive mode;

do $gate$
begin
  if exists (select 1 from public.social_blocks) then
    raise exception 'MESITA-8245: social_blocks holds a row; nothing was dropped';
  end if;
end;
$gate$;

-- #7904 removed the last use; what main still holds is its name in a list of
-- foreign keys (KEPT), which no query reads.
-- contract-drop-ok: #7904
drop table public.social_blocks;

commit;
