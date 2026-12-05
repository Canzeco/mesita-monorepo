-- MESITA-5623 — the agents' two secrets live in Vault, like the ElevenLabs key.
--
--   agents_tool_secret                   what an ElevenLabs agent tool presents as
--                                        `x-agent-secret` (was agents_config.toolSecret)
--   elevenlabs_post_call_webhook_secret  what signs a post-call event (was
--                                        agents_config.postCallWebhook.secret). Its Vault
--                                        description is the id of the workspace webhook it
--                                        was minted for.
--
-- Three functions, service_role only:
--   service_agent_secret(name)                 read one: { secret, ref }, or null
--   service_agent_secret_set(name, secret, ref) write one (sync mode "webhook"; a rotation)
--   service_agent_secrets_to_vault(remove)     copy what app_config still holds in plain
--                                              text into Vault, and with remove = true take
--                                              it out of app_config in the same transaction
--
-- This migration only COPIES (remove = false). Supabase applies a migration
-- minutes before it redeploys the functions (supabase/CLAUDE.md#contract-drops):
-- the functions live in those minutes still read app_config, and taking the
-- values out now would refuse every agent tool call and every post-call event
-- until the deploy ends. The functions of this same PR read Vault only, and the
-- agents deploy that follows the merge calls service_agent_secrets_to_vault(true)
-- as the last act of sync mode "webhook", after it has seen the new sync
-- function and the new post-call door answer. Every later sync does it again:
-- it is idempotent.
--
-- Vault wins: a value is copied only when Vault holds none under that name, so
-- plain text written back by an old function can never replace a newer secret.
-- No secret is in this file, and none is returned by the two writers.
--
-- Rotate the tool secret (then run the agents deploy, which pushes it to the tools):
--   select public.service_agent_secret_set('agents_tool_secret', '<64 hex>');

create or replace function public.service_agent_secret(p_name text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('secret', s.decrypted_secret, 'ref', coalesce(s.description, ''))
  from vault.decrypted_secrets s
  where s.name = p_name
    and p_name in ('agents_tool_secret', 'elevenlabs_post_call_webhook_secret')
  limit 1;
$$;

create or replace function public.service_agent_secret_set(p_name text, p_secret text, p_ref text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_secret text := btrim(coalesce(p_secret, ''));
begin
  if p_name is null or p_name not in ('agents_tool_secret', 'elevenlabs_post_call_webhook_secret') then
    raise exception 'service_agent_secret_set: unknown secret name' using errcode = '22023';
  end if;
  if v_secret = '' then
    raise exception 'service_agent_secret_set: empty secret for %', p_name using errcode = '22023';
  end if;
  -- Two writers of one name wait for each other instead of colliding on the unique name.
  perform pg_advisory_xact_lock(pg_catalog.hashtext('service_agent_secret_set:' || p_name));
  select s.id into v_id from vault.secrets s where s.name = p_name;
  if v_id is null then
    perform vault.create_secret(v_secret, p_name, coalesce(p_ref, ''));
  else
    perform vault.update_secret(v_id, v_secret, p_name, coalesce(p_ref, ''));
  end if;
end;
$$;

create or replace function public.service_agent_secrets_to_vault(p_remove boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg jsonb;
  v_next jsonb;
  v_tool text;
  v_hook jsonb;
  v_hook_secret text;
  v_copied text[] := '{}';
  v_removed text[] := '{}';
begin
  -- The row lock makes two runs, and a run against a config save, take turns.
  select c.agents_config into v_cfg from public.app_config c where c.id = 1 for update;
  if v_cfg is null or pg_catalog.jsonb_typeof(v_cfg) <> 'object' then
    return pg_catalog.jsonb_build_object('copied', '[]'::jsonb, 'removed', '[]'::jsonb);
  end if;

  v_tool := btrim(coalesce(v_cfg ->> 'toolSecret', ''));
  if v_tool <> '' and not exists (select 1 from vault.secrets s where s.name = 'agents_tool_secret') then
    perform public.service_agent_secret_set('agents_tool_secret', v_tool);
    v_copied := v_copied || 'agents_tool_secret'::text;
  end if;

  v_hook := case when pg_catalog.jsonb_typeof(v_cfg -> 'postCallWebhook') = 'object' then v_cfg -> 'postCallWebhook' end;
  v_hook_secret := btrim(coalesce(v_hook ->> 'secret', ''));
  if v_hook_secret <> ''
     and not exists (select 1 from vault.secrets s where s.name = 'elevenlabs_post_call_webhook_secret') then
    perform public.service_agent_secret_set(
      'elevenlabs_post_call_webhook_secret', v_hook_secret, btrim(coalesce(v_hook ->> 'id', ''))
    );
    v_copied := v_copied || 'elevenlabs_post_call_webhook_secret'::text;
  end if;

  if p_remove then
    v_next := v_cfg;
    -- A key leaves only when Vault holds that secret, or the key held none.
    if v_cfg ? 'toolSecret'
       and (v_tool = '' or exists (select 1 from vault.secrets s where s.name = 'agents_tool_secret')) then
      v_next := v_next - 'toolSecret';
      v_removed := v_removed || 'toolSecret'::text;
    end if;
    -- The whole key: the webhook's id is the Vault secret's description now,
    -- and an id kept here would go stale at the next new webhook.
    if v_cfg ? 'postCallWebhook'
       and (v_hook_secret = ''
            or exists (select 1 from vault.secrets s where s.name = 'elevenlabs_post_call_webhook_secret')) then
      v_next := v_next - 'postCallWebhook';
      v_removed := v_removed || 'postCallWebhook'::text;
    end if;
    if v_next is distinct from v_cfg then
      update public.app_config c set agents_config = v_next where c.id = 1;
    end if;
  end if;

  return pg_catalog.jsonb_build_object('copied', pg_catalog.to_jsonb(v_copied), 'removed', pg_catalog.to_jsonb(v_removed));
end;
$$;

revoke all on function public.service_agent_secret(text) from public, anon, authenticated;
revoke all on function public.service_agent_secret_set(text, text, text) from public, anon, authenticated;
revoke all on function public.service_agent_secrets_to_vault(boolean) from public, anon, authenticated;
grant execute on function public.service_agent_secret(text) to service_role;
grant execute on function public.service_agent_secret_set(text, text, text) to service_role;
grant execute on function public.service_agent_secrets_to_vault(boolean) to service_role;

comment on function public.service_agent_secret(text) is
  'Reads agents_tool_secret or elevenlabs_post_call_webhook_secret from Vault as { secret, ref }. service_role only (MESITA-5623).';
comment on function public.service_agent_secret_set(text, text, text) is
  'Creates or replaces one of the two agent secrets in Vault; ref is what it belongs to (the webhook id). service_role only (MESITA-5623).';
comment on function public.service_agent_secrets_to_vault(boolean) is
  'Copies toolSecret and postCallWebhook.secret from app_config.agents_config into Vault when Vault holds none, and with true removes them from app_config. Idempotent. service_role only (MESITA-5623).';

-- Copy now; the values stay in app_config until the functions that read Vault are live.
select public.service_agent_secrets_to_vault(false);
