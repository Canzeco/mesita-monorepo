-- MESITA-6230 — is_super_admin() is the Google identity bound to the row, not
-- an email match: an email-code session with an operator's email, or another
-- user holding that email, must not pass (realtime_place_listener reads it).

begin;

create extension if not exists pgtap with schema public;

select plan(5);

delete from public.super_admins;
insert into auth.users (id, email, instance_id, aud, role)
values ('6230aaaa-0000-0000-0000-000000000001', 'op-6230@mesita.test',
        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated')
on conflict (id) do nothing;
insert into public.super_admins (email, user_id)
values ('op-6230@mesita.test', '6230aaaa-0000-0000-0000-000000000001');

create function pg_temp.as_session(p_uid text, p_meta jsonb) returns boolean language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_uid, 'role', 'authenticated', 'email', 'op-6230@mesita.test',
    'app_metadata', p_meta)::text, true);
  return public.is_super_admin();
end $$;

select is(pg_temp.as_session('6230aaaa-0000-0000-0000-000000000001',
  '{"provider":"google","providers":["google"]}'), true,
  'the linked Google session passes');
select is(pg_temp.as_session('6230aaaa-0000-0000-0000-000000000001',
  '{"provider":"email","providers":["email"]}'), false,
  'an email-code session of the same user is refused');
select is(pg_temp.as_session('6230aaaa-0000-0000-0000-000000000001',
  '{"provider":"google","providers":["google","email"]}'), false,
  'a Google session whose account also holds another identity is refused');
select is(pg_temp.as_session('6230bbbb-0000-0000-0000-000000000002',
  '{"provider":"google","providers":["google"]}'), false,
  'a Google session of a different user holding the email is refused');

update public.super_admins set user_id = null where email = 'op-6230@mesita.test';
select is(pg_temp.as_session('6230aaaa-0000-0000-0000-000000000001',
  '{"provider":"google","providers":["google"]}'), false,
  'a row not yet bound to a user admits nobody here');

select * from finish();
rollback;
