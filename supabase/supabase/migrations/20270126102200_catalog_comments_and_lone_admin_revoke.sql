-- MESITA-6196 (Super Audit):
--
--   1. The catalog comments name what runs: retired tables, views and Edge
--      Function names (place_profiles, reservation_tickets, consumer-web-*,
--      admin-web-*, business-web-*, supabase-cron-*, eleven-webhook-post-call)
--      become the current ones. Each comment is read, rewritten by the table
--      below and written back, so a comment that already reads right is not
--      touched and a re-run changes nothing.
--   2. admin_revoke_admin: an email that is not on the allowlist is a no-op
--      (0 removed) even when one admin is left. "last_admin" is raised only
--      when the email is listed and is the last row.

-- ══════════════════════════════════════════════════════════════════════════
-- 1. Comments
-- ══════════════════════════════════════════════════════════════════════════

do $comments$
declare
  -- old text, new text; applied in order, so the longer phrases go first.
  swaps constant text[][] := array[
    array['1:1 with public.place_profiles, the Atlas-sourced profile, on a shared primary key.',
          'Its Google facts, settings and other children sit in tables keyed by place_id (place_google, place_settings, ...).'],
    array['upcoming reservation_tickets', 'upcoming reservations'],
    array['Read by admin-web-list-place-opens for Configurations › Creation', 'Read by the Admin console for Configurations › Creation'],
    array['Written by place_verification_approve and business-web-* EFs', 'Written by place_verification_approve and the business-* EFs'],
    array['Edited from Admin › Payments › Credits Limit (admin-web-save-credits-limit)', 'Edited from Admin › Payments › Credits Limit (an admin-* Edge Function)'],
    array['Written only by business-web-set-cashback', 'Written only by a business-* Edge Function'],
    array['admin-web-save-cashback-defaults', 'admin-cashback-defaults-save'],
    array['admin-web-grant-credit-line', 'admin-credit-line-grant'],
    array['admin-web-resolve-money-issue', 'admin-money-issue-resolve'],
    array['admin-web-get-config / admin-web-update-config', 'admin-config-get / admin-config-update'],
    array['admin-web-get-config', 'admin-config-get'],
    array['admin-web-update-config', 'admin-config-update'],
    array['business-web-sign-loyalty-cards-contract', 'business-loyalty-cards-contract-sign'],
    array['business-web-invite-editor', 'business-editor-invite'],
    array['business-web-call-place-code', 'business-place-code-call'],
    array['business-web-check-place-code', 'business-place-code-check'],
    array['consumer-web-start-place-create', 'consumer-place-create-start'],
    array['consumer-web-create-place', 'consumer-place-create'],
    array['consumer-web-get-gift-link', 'consumer-gift-link-get'],
    array['consumer-web-ask-memo', 'consumer-memo-ask'],
    array['supabase-cron-refresh-instagram-token', 'cron-instagram-token-refresh'],
    array['supabase-cron-reconcile-wallet', 'cron-wallet-reconcile'],
    array['supabase-cron-settle-wallet', 'cron-wallet-settle'],
    array['eleven-webhook-post-call', 'webhook-elevenlabs-post-call']
  ];
  stale constant text := 'place_profiles|reservation_tickets|consumer-web-|admin-web-|business-web-|supabase-cron-|eleven-webhook-post-call';
  r record;
  fresh text;
  i integer;
begin
  for r in
    select c.oid as objoid, d.objsubid, d.description, c.relname, c.relkind::text as relkind,
           a.attname
      from pg_description d
      join pg_class c on c.oid = d.objoid and d.classoid = 'pg_class'::regclass
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      left join pg_attribute a on a.attrelid = c.oid and a.attnum = d.objsubid and d.objsubid > 0
     where c.relkind in ('r', 'p', 'v', 'm')
       and d.description ~ stale
  loop
    fresh := r.description;
    for i in 1 .. array_length(swaps, 1) loop
      fresh := replace(fresh, swaps[i][1], swaps[i][2]);
    end loop;
    continue when fresh = r.description;

    if r.objsubid > 0 then
      execute format('comment on column public.%I.%I is %L', r.relname, r.attname, fresh);
    elsif r.relkind in ('v') then
      execute format('comment on view public.%I is %L', r.relname, fresh);
    elsif r.relkind in ('m') then
      execute format('comment on materialized view public.%I is %L', r.relname, fresh);
    else
      execute format('comment on table public.%I is %L', r.relname, fresh);
    end if;
  end loop;

  for r in
    select p.oid::regprocedure::text as sig, d.description
      from pg_description d
      join pg_proc p on p.oid = d.objoid and d.classoid = 'pg_proc'::regclass
     where p.pronamespace = 'public'::regnamespace
       and p.prokind in ('f', 'p')
       and d.description ~ stale
  loop
    fresh := r.description;
    for i in 1 .. array_length(swaps, 1) loop
      fresh := replace(fresh, swaps[i][1], swaps[i][2]);
    end loop;
    continue when fresh = r.description;
    execute format('comment on function %s is %L', r.sig, fresh);
  end loop;

  -- What no swap covered is said, not failed on: the next audit sees it.
  for r in
    select c.relname as n from pg_description d
      join pg_class c on c.oid = d.objoid and d.classoid = 'pg_class'::regclass
      join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'public'
     where d.description ~ stale
  loop
    raise notice 'MESITA-6196: a comment on % still names a retired name', r.n;
  end loop;
end $comments$;

-- ══════════════════════════════════════════════════════════════════════════
-- 2. A lone admin's typo is a no-op
-- ══════════════════════════════════════════════════════════════════════════

create or replace function public.admin_revoke_admin(p_email text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_removed integer;
  v_count integer;
begin
  -- Serialize all revokes so the "never empty the allowlist" check can't race.
  perform pg_advisory_xact_lock(hashtext('public.super_admins:revoke'));

  -- An email that is not on the list removes nothing, whoever is left.
  if not exists (select 1 from public.super_admins where email = p_email) then
    return 0;
  end if;

  select count(*) into v_count from public.super_admins;
  if v_count <= 1 then
    raise exception 'last_admin'
      using errcode = 'P0001',
            hint = 'Cannot remove the last remaining admin.';
  end if;

  delete from public.super_admins where email = p_email;
  get diagnostics v_removed = row_count;
  return v_removed;
end;
$$;

revoke all on function public.admin_revoke_admin(text) from public;
revoke all on function public.admin_revoke_admin(text) from anon, authenticated;
grant execute on function public.admin_revoke_admin(text) to service_role;
