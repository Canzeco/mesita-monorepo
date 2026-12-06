-- MESITA-6230 — public.is_super_admin() judges the session like the Edge
-- Functions (checkSuperAdmin, MESITA-5967): a Google-only account whose auth
-- user IS super_admins.user_id. The email only finds the row.
--
-- Before: the JWT email alone. realtime_place_listener calls it, so an
-- email-code account holding an operator's email could join any place:<id>
-- channel. Now such a session, a session of a different user holding the
-- email, and a row not yet bound to a user (the Edge Function binds it at the
-- first Google sign-in; a stable function writes nothing) are all refused.
--
-- Replace the body only: no data change, grants are kept (service_role only
-- since MESITA-6196; the realtime policy runs it as the definer's callee).

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.super_admins sa
    where sa.email = lower(coalesce(auth.jwt() ->> 'email', ''))
      and sa.user_id is not null
      and sa.user_id = auth.uid()
      and auth.jwt() -> 'app_metadata' ->> 'provider' = 'google'
      and jsonb_typeof(auth.jwt() -> 'app_metadata' -> 'providers') = 'array'
      and jsonb_array_length(auth.jwt() -> 'app_metadata' -> 'providers') > 0
      and not exists (
        select 1
        from jsonb_array_elements_text(auth.jwt() -> 'app_metadata' -> 'providers') p
        where p <> 'google'
      )
  );
$$;

comment on function public.is_super_admin() is
  'SECURITY DEFINER helper: true when the session is a Google-only account whose auth user is super_admins.user_id (the Edge Function rule, MESITA-5967). Not a product RPC; EXECUTE is service_role only.';
