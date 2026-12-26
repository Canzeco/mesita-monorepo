-- MESITA-6196 — the doors a guest's browser can reach, and the one admin
-- revoke that must not lock the console out.
--
-- What a failure here would cost: a guest's browser lists every guest's
-- avatar folder (their user ids), writes a file under another name than the
-- app's, or reads its whole consumers row; or a typo in the revoke box makes
-- the lone admin's console answer "last admin" and hides the real mistake.

begin;

create extension if not exists pgtap with schema public;

select plan(14);

-- ━━━ consumer-avatars ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is_empty(
  $$select polname from pg_policy
     where polrelid = 'storage.objects'::regclass and polname = 'consumer_avatars_public_read'$$,
  'nobody lists the avatars bucket (public object URLs keep working)'
);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6196'),
  ('00000000-0000-4000-8000-0000000b6196');

-- One probe: upload as the guest a0 (the JWT subject) under the given name.
create function pg_temp.upload(p_name text) returns text language plpgsql as $$
declare verdict text;
begin
  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-4000-8000-0000000a6196","role":"authenticated"}', true);
  set local role authenticated;
  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('consumer-avatars', p_name, '00000000-0000-4000-8000-0000000a6196');
    verdict := 'OK';
  exception when others then
    verdict := sqlstate;
  end;
  reset role;
  return verdict;
end $$;

select is(
  pg_temp.upload('00000000-0000-4000-8000-0000000a6196/1760000000000-6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f.jpg'),
  'OK', 'a guest uploads <their id>/<ms>-<uuid>.jpg');
select is(
  pg_temp.upload('00000000-0000-4000-8000-0000000a6196/1760000000001-6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f.webp'),
  'OK', 'and a webp the same way');
select is(
  pg_temp.upload('00000000-0000-4000-8000-0000000b6196/1760000000000-6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f.jpg'),
  '42501', 'not into another guest''s folder');
select is(
  pg_temp.upload('00000000-0000-4000-8000-0000000a6196/avatar.jpg'),
  '42501', 'not under a name of their own choosing');
select is(
  pg_temp.upload('00000000-0000-4000-8000-0000000a6196/instagram-photo-1.jpg'),
  '42501', 'not the Instagram copy''s name (only the service role writes it)');
select is(
  pg_temp.upload('00000000-0000-4000-8000-0000000a6196/1760000000002-6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f.svg'),
  '42501', 'not another file type');
select is(
  pg_temp.upload('00000000-0000-4000-8000-0000000a6196/nested/1760000000003-6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f.jpg'),
  '42501', 'not in a sub-folder');

-- MESITA-7899: a new photo is a new object; a guest's token never overwrites
-- or deletes one (the service role does every delete).
select is_empty(
  $$select polname from pg_policy
     where polrelid = 'storage.objects'::regclass
       and pg_get_expr(polqual, polrelid) like '%consumer-avatars%'
       and polcmd <> 'a'
    union all
    select polname from pg_policy
     where polrelid = 'storage.objects'::regclass
       and pg_get_expr(polwithcheck, polrelid) like '%consumer-avatars%'
       and polcmd <> 'a'$$,
  'the only guest policy on the avatars bucket is the insert'
);

-- ━━━ Grants ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('authenticated', 'public.consumers', 'SELECT')
    and not has_table_privilege('anon', 'public.consumers', 'SELECT'),
  'no signed-in browser reads public.consumers directly');

select ok(
  not has_function_privilege('authenticated', 'public.is_super_admin()', 'EXECUTE')
    and not has_function_privilege('anon', 'public.is_super_admin()', 'EXECUTE'),
  'a signed-in guest cannot ask whether an email is an admin');

select ok(
  not has_function_privilege('anon', 'public.place_family_keys(text[])', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_family_keys(text[])', 'EXECUTE')
    and to_regprocedure('public.place_family_keys(text[], jsonb, text)') is null,
  'place_family_keys has one form, and no client role runs it');

-- ━━━ A lone admin's typo is a no-op ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The test database starts with one allowlist row at most; make it exactly one.
delete from public.super_admins;
insert into public.super_admins (email) values ('only-6196@mesita.test');

select is(
  public.admin_revoke_admin('typo-6196@mesita.test'), 0,
  'revoking an email that is not listed removes nothing and does not say last_admin');
select throws_ok(
  $$select public.admin_revoke_admin('only-6196@mesita.test')$$,
  'P0001', 'last_admin',
  'revoking the last listed admin is still refused');

select * from finish();
rollback;
