-- MESITA-7945 and MESITA-7910: four short overloads of money functions go. The
-- long signature of each stays, untouched, and is the only one production runs:
--   admin_decide_credit_line(uuid, text, text, uuid, text)
--   admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text, text)
--   wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean, text)
--   place_credit_limit(uuid, boolean)
--
-- Each short one is a single select that calls its long one: no lock, check or
-- write of its own. The first two add 'standard', the third 'mxn'; the fourth
-- answers the greater of the two livemodes.
--
-- Proved before this file was written (read-only, 2026-12-26 04:56Z):
--   * deployed source: all 338 Edge Functions were listed, downloaded and
--     scanned. PostgREST picks an overload by the argument names sent, and the
--     only three rpc sites send every name of the long signature, the last one
--     never undefined: admin-credit-line-decide and admin-credit-line-grant
--     (p_kind, 'standard' when the body names none) and consumer-bid-send
--     (p_currency, 'mxn' when the body names none). None calls
--     place_credit_limit in either form.
--   * pg_stat_statements holds 657 PostgREST calls of place_credit_limit(uuid)
--     since 2026-11-15; #5345 (MESITA-5409) removed the last such call, and the count
--     did not move between two readings.
--   * production catalog: the calls in function bodies are the four short forms
--     calling their long ones, and six functions calling place_credit_limit,
--     each with two arguments. No view, policy, trigger, default, constraint,
--     index, cron job or pg_depend row names any of the four.
--
-- One transaction, no table locked, no data touched. Idempotent.
--
-- Rollback: a follow-up migration that runs the definitions below as they
-- stand, then notifies pgrst to reload the schema.
--
--   CREATE OR REPLACE FUNCTION public.admin_decide_credit_line(p_line_id uuid, p_action text, p_note text, p_admin uuid)
--    RETURNS jsonb
--    LANGUAGE sql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--     select public.admin_decide_credit_line(p_line_id, p_action, p_note, p_admin, 'standard');
--   $function$;
--   -- owner: postgres
--   alter function public.admin_decide_credit_line(uuid, text, text, uuid) owner to postgres;
--   -- proacl: {postgres=X/postgres,service_role=X/postgres}
--   revoke all on function public.admin_decide_credit_line(uuid, text, text, uuid) from public, anon, authenticated;
--   grant execute on function public.admin_decide_credit_line(uuid, text, text, uuid) to service_role;
--   comment on function public.admin_decide_credit_line(uuid, text, text, uuid) is
--     'MESITA-5409, MESITA-7407, MESITA-7712: approve or reject a pending STANDARD request (a balance limit): admin_decide_credit_line(…, ''standard''). A special line is refused with kind_mismatch.';
--
--   CREATE OR REPLACE FUNCTION public.admin_grant_credit_line(p_place_id uuid, p_livemode boolean, p_local_cents bigint, p_note text, p_admin uuid, p_admin_email text)
--    RETURNS jsonb
--    LANGUAGE sql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--     select public.admin_grant_credit_line(p_place_id, p_livemode, p_local_cents, p_note, p_admin, p_admin_email, 'standard');
--   $function$;
--   -- owner: postgres
--   alter function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text) owner to postgres;
--   -- proacl: {postgres=X/postgres,service_role=X/postgres}
--   revoke all on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text) from public, anon, authenticated;
--   grant execute on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text) to service_role;
--   comment on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text) is
--     'MESITA-5409 (operator): Grant credit line, the escape hatch: an approved manual line of any amount in the place''s currency (fx_source manual, no US$, note required). It copies the fee terms of the newest signed line (500/500/500 with none) and never sets the place''s fee. Called by admin-credit-line-grant. Service role only.';
--
--   CREATE OR REPLACE FUNCTION public.wallet_bid_open(p_consumer_id uuid, p_request_id uuid, p_amount_cents integer, p_place_ids uuid[], p_card_pm_id text, p_show_profile boolean, p_livemode boolean)
--    RETURNS jsonb
--    LANGUAGE sql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--     select public.wallet_bid_open(p_consumer_id, p_request_id, p_amount_cents, p_place_ids,
--                                   p_card_pm_id, p_show_profile, p_livemode, 'mxn'::text);
--   $function$;
--   -- owner: postgres
--   alter function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) owner to postgres;
--   -- proacl: {postgres=X/postgres,service_role=X/postgres}
--   revoke all on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) from public, anon, authenticated;
--   grant execute on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) to service_role;
--   comment on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) is
--     'MESITA-6773: the peso form of wallet_bid_open(..., p_currency), for a caller that names no currency. Drop once nothing calls it. Service role only.';
--
--   CREATE OR REPLACE FUNCTION public.place_credit_limit(p_place_id uuid)
--    RETURNS bigint
--    LANGUAGE sql
--    STABLE SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--     select greatest(public.place_credit_limit(p_place_id, true), public.place_credit_limit(p_place_id, false));
--   $function$;
--   -- owner: postgres
--   alter function public.place_credit_limit(uuid) owner to postgres;
--   -- proacl: {postgres=X/postgres,service_role=X/postgres}
--   revoke all on function public.place_credit_limit(uuid) from public, anon, authenticated;
--   grant execute on function public.place_credit_limit(uuid) to service_role;
--   comment on function public.place_credit_limit(uuid) is
--     'MESITA-5409 bridge: the larger of place_credit_limit(place, true/false), for Edge Functions deployed before credit lines. Nothing in the repo calls it; drop it in a later migration.';

begin;

-- contract-drop-ok: unused short overload, admin-credit-line-decide always sends p_kind
drop function if exists public.admin_decide_credit_line(uuid, text, text, uuid);

-- contract-drop-ok: unused short overload, admin-credit-line-grant always sends p_kind
drop function if exists public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text);

-- contract-drop-ok: unused short overload, consumer-bid-send always sends p_currency
drop function if exists public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean);

-- contract-drop-ok: unused short overload, no function calls place_credit_limit over rpc
drop function if exists public.place_credit_limit(uuid);

notify pgrst, 'reload schema';

commit;
