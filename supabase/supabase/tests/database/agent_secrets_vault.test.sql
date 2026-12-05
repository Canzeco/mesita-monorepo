-- MESITA-5623 — the agents' tool secret and the post-call signing secret live
-- in Vault. app_config.agents_config holds neither once they have been moved,
-- only the service role reads or writes them, and Vault wins over plain text
-- an old function writes back.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

-- ━━━ Who may call ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.service_agent_secret(text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.service_agent_secret(text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.service_agent_secret_set(text, text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.service_agent_secret_set(text, text, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.service_agent_secrets_to_vault(boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.service_agent_secrets_to_vault(boolean)', 'EXECUTE'),
  'no client role can read, write or move an agent secret'
);
select ok(
  has_function_privilege('service_role', 'public.service_agent_secret(text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.service_agent_secret_set(text, text, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.service_agent_secrets_to_vault(boolean)', 'EXECUTE'),
  'the service role can'
);

-- ━━━ The state before the move: both secrets in plain text, none in Vault ━━━

delete from vault.secrets where name in ('agents_tool_secret', 'elevenlabs_post_call_webhook_secret');
update public.app_config
   set agents_config = jsonb_build_object(
     'agents', jsonb_build_object('a1', jsonb_build_object('id', 'agent_x')),
     'toolSecret', 'tsec_plain_1',
     'postCallWebhook', jsonb_build_object(
       'id', 'wh_1', 'url', 'https://proj.supabase.co/functions/v1/webhook-elevenlabs-post-call',
       'secret', 'wsec_plain_1', 'createdAt', '2026-12-04T00:00:00Z'))
 where id = 1;

-- ━━━ What the migration does: copy, and leave app_config as it was ━━━━━━━━━━

select is(
  public.service_agent_secrets_to_vault(false),
  '{"copied": ["agents_tool_secret", "elevenlabs_post_call_webhook_secret"], "removed": []}'::jsonb,
  'the copy says which secrets it copied, by name, never a value'
);
select is(
  jsonb_build_array(
    public.service_agent_secret('agents_tool_secret'),
    public.service_agent_secret('elevenlabs_post_call_webhook_secret')),
  '[{"secret": "tsec_plain_1", "ref": ""}, {"secret": "wsec_plain_1", "ref": "wh_1"}]'::jsonb,
  'Vault holds both live values, the signing secret with its webhook id'
);
select ok(
  (select c.agents_config ->> 'toolSecret' = 'tsec_plain_1'
          and c.agents_config #>> '{postCallWebhook,secret}' = 'wsec_plain_1'
     from public.app_config c where c.id = 1),
  'the copy takes nothing out of app_config: the functions live at that moment still read it'
);
select is_empty(
  $$select name from vault.secrets
     where name in ('agents_tool_secret', 'elevenlabs_post_call_webhook_secret')
       and secret in ('tsec_plain_1', 'wsec_plain_1')$$,
  'Vault stores them encrypted'
);

-- ━━━ The move: Vault keeps them, app_config holds neither ━━━━━━━━━━━━━━━━━━━

select is(
  public.service_agent_secrets_to_vault(true),
  '{"copied": [], "removed": ["toolSecret", "postCallWebhook"]}'::jsonb,
  'the move says which keys left app_config'
);
select ok(
  (select not (c.agents_config ? 'toolSecret')
          and not (c.agents_config ? 'postCallWebhook')
          and c.agents_config::text not like '%tsec_plain_1%'
          and c.agents_config::text not like '%wsec_plain_1%'
     from public.app_config c where c.id = 1),
  'app_config.agents_config holds no tool secret and no signing secret after the move'
);
select is(
  (select c.agents_config from public.app_config c where c.id = 1),
  '{"agents": {"a1": {"id": "agent_x"}}}'::jsonb,
  'and keeps everything else'
);
select is(
  jsonb_build_array(
    public.service_agent_secret('agents_tool_secret') ->> 'secret',
    public.service_agent_secret('elevenlabs_post_call_webhook_secret') ->> 'secret',
    public.service_agent_secret('elevenlabs_post_call_webhook_secret') ->> 'ref'),
  '["tsec_plain_1", "wsec_plain_1", "wh_1"]'::jsonb,
  'the door and the tools still read the same secrets, from Vault'
);
select is(
  public.service_agent_secrets_to_vault(true),
  '{"copied": [], "removed": []}'::jsonb,
  'a second move changes nothing'
);

-- ━━━ Vault wins over plain text written back ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.app_config
   set agents_config = agents_config
     || '{"toolSecret": "tsec_stale", "postCallWebhook": {"id": "wh_stale", "secret": "wsec_stale"}}'::jsonb
 where id = 1;
select public.service_agent_secrets_to_vault(true);
select is(
  jsonb_build_array(
    public.service_agent_secret('agents_tool_secret') ->> 'secret',
    public.service_agent_secret('elevenlabs_post_call_webhook_secret'),
    (select c.agents_config from public.app_config c where c.id = 1)),
  '["tsec_plain_1", {"secret": "wsec_plain_1", "ref": "wh_1"}, {"agents": {"a1": {"id": "agent_x"}}}]'::jsonb,
  'plain text an old function wrote back never replaces what Vault holds, and leaves at the next move'
);

-- ━━━ A new webhook: mode webhook replaces the secret in Vault ━━━━━━━━━━━━━━━

select public.service_agent_secret_set('elevenlabs_post_call_webhook_secret', '  wsec_new_2  ', 'wh_2');
select is(
  public.service_agent_secret('elevenlabs_post_call_webhook_secret'),
  '{"secret": "wsec_new_2", "ref": "wh_2"}'::jsonb,
  'a recreated webhook''s secret replaces the old one, trimmed, with its id'
);
select is(
  (select count(*)::int from vault.secrets
    where name in ('agents_tool_secret', 'elevenlabs_post_call_webhook_secret')),
  2,
  'one Vault row per secret, however often it is saved'
);

-- ━━━ Only these two names, and never an empty secret ━━━━━━━━━━━━━━━━━━━━━━━

select vault.create_secret('another-secret', 'mesita_5623_other_secret', 'not an agent secret');
select is(
  public.service_agent_secret('mesita_5623_other_secret'),
  null::jsonb,
  'the reader answers no other Vault secret'
);
select throws_ok(
  $$select public.service_agent_secret_set('mesita_5623_other_secret', 'x')$$,
  '22023', null, 'the writer writes no other Vault secret'
);
select throws_ok(
  $$select public.service_agent_secret_set('agents_tool_secret', '   ')$$,
  '22023', null, 'and never an empty one'
);

select * from finish();
rollback;
