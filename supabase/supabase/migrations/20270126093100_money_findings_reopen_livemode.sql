-- MESITA-5888 — a money finding stays on Admin › Money issues until it is
-- really fixed, and only in the Stripe mode it belongs to.
--
--   wallet_reconcile_findings.livemode  the Stripe mode of the finding's
--                                       subject: a purchase's or a payment's
--                                       own livemode, filled on insert by a
--                                       trigger (the nightly check and the fee
--                                       findings both), backfilled here. Null
--                                       on a subject with no mode of its own
--                                       (a guest's balance, a Stripe event):
--                                       listed in either mode.
--   wallet_note_finding()               the write of a finding that happened
--                                       again (the fee findings, wallet/fee.ts
--                                       noteFeeFinding). On a finding an admin
--                                       already marked resolved, the new
--                                       occurrence takes a NEW id, so the
--                                       resolution (kept, with its note) no
--                                       longer hides it; first_seen_at starts
--                                       again. An unresolved finding keeps its
--                                       id and is bumped, as before.
--
-- Additive and safe to run twice: one nullable column (if not exists), one
-- trigger and one function created or replaced, an idempotent backfill.
-- EF-only as before: the function runs for service_role alone.

-- ── 1. The Stripe mode of a finding ─────────────────────────────────────────
alter table public.wallet_reconcile_findings
  add column if not exists livemode boolean;

comment on column public.wallet_reconcile_findings.livemode is
  'MESITA-5888: the Stripe mode of the subject (wallet_purchases / wallet_payments .livemode), filled on insert by trigger function internal.wallet_reconcile_findings_livemode. Null = the subject has no mode of its own; Admin › Money issues lists it in either mode.';

create or replace function internal.wallet_reconcile_findings_livemode()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.livemode is null then
    if new.subject_kind = 'purchase' then
      select p.livemode into new.livemode from public.wallet_purchases p where p.id = new.subject_id;
    elsif new.subject_kind = 'payment' then
      select w.livemode into new.livemode from public.wallet_payments w where w.id = new.subject_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists wallet_reconcile_findings_livemode on public.wallet_reconcile_findings;
create trigger wallet_reconcile_findings_livemode
  before insert on public.wallet_reconcile_findings
  for each row execute function internal.wallet_reconcile_findings_livemode();

revoke all on function internal.wallet_reconcile_findings_livemode() from public, anon, authenticated;

update public.wallet_reconcile_findings f
   set livemode = p.livemode
  from public.wallet_purchases p
 where f.livemode is null and f.subject_kind = 'purchase' and p.id = f.subject_id;

update public.wallet_reconcile_findings f
   set livemode = w.livemode
  from public.wallet_payments w
 where f.livemode is null and f.subject_kind = 'payment' and w.id = f.subject_id;

-- ── 2. A finding that happened again ───────────────────────────────────────
create or replace function public.wallet_note_finding(
  p_check text,
  p_subject_kind text,
  p_subject_id uuid,
  p_detail jsonb
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
begin
  if p_check is null or btrim(p_check) = '' or p_subject_kind is null or p_subject_id is null then
    raise exception 'wallet_note_finding: check, subject_kind and subject_id are required';
  end if;
  insert into public.wallet_reconcile_findings as f (check_key, subject_kind, subject_id, detail, first_seen_at, last_seen_at)
  values (p_check, p_subject_kind, p_subject_id, coalesce(p_detail, '{}'::jsonb), now(), now())
  on conflict (check_key, subject_kind, subject_id) do update
    set detail = excluded.detail,
        last_seen_at = excluded.last_seen_at,
        id = case
               when exists (select 1 from public.wallet_money_issue_resolutions r
                             where r.subject_kind = 'finding' and r.subject_id = f.id)
               then gen_random_uuid() else f.id end,
        first_seen_at = case
               when exists (select 1 from public.wallet_money_issue_resolutions r
                             where r.subject_kind = 'finding' and r.subject_id = f.id)
               then excluded.first_seen_at else f.first_seen_at end
  returning f.id into v_id;
  return v_id;
end;
$$;

comment on function public.wallet_note_finding(text, text, uuid, jsonb) is
  'MESITA-5888: writes a finding that happened (again). A finding already marked resolved takes a new id, so it lists again; its resolution row stays as the record. Called by the fee findings (wallet/fee.ts noteFeeFinding). service_role only.';

revoke all on function public.wallet_note_finding(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wallet_note_finding(text, text, uuid, jsonb) to service_role;
