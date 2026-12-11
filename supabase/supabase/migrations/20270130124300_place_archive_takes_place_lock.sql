-- MESITA-6617: deleting a place takes the place lock. admin-place-delete
-- (archivePlace) wrote places.status, then revoked the team and the open
-- invites as separate PostgREST calls, without the lock place_invite_accept
-- takes (MESITA-6604): an invite accepted at the same moment could pass the
-- archived check before the status write committed and insert its editor
-- after the team revoke ran, leaving a live editor on a deleted place.
--
-- place_archive takes the same advisory lock, then archives the place (when it
-- is not archived already), revokes its live team rows (revoked_by
-- 'place_archived') and its open invites, all in one transaction at one
-- timestamp — the same three writes the TS code made. An already archived
-- place writes no status but runs the close again, so a retry finishes it.
-- The voucher and pay switches stay in the EF (they seat nobody).

create or replace function public.place_archive(p_place_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_from text;
  v_now timestamptz := now();
  v_members integer;
  v_invites integer;
begin
  -- The same key as place_invite_accept and place_verification_approve.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));

  select status::text into v_from from public.places where id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_from is distinct from 'archived' then
    update public.places set status = 'archived' where id = p_place_id;
  end if;

  update public.place_members
     set revoked_at = v_now, revoked_by = 'place_archived', updated_at = v_now
   where place_id = p_place_id and revoked_at is null;
  get diagnostics v_members = row_count;

  update public.place_invites
     set revoked_at = v_now
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  get diagnostics v_invites = row_count;

  return jsonb_build_object(
    'ok', true,
    'from', v_from,
    'archived_now', v_from is distinct from 'archived',
    'members_revoked', v_members,
    'invites_revoked', v_invites
  );
end;
$function$;

revoke all on function public.place_archive(uuid) from public, anon, authenticated;
grant execute on function public.place_archive(uuid) to service_role;

comment on function public.place_archive(uuid) is
  'MESITA-6617 Places: admin-place-delete''s archive. Under the place lock (hashtext(''place_verification:''||id), as place_invite_accept) sets places.status archived unless it already is, then revokes the live team rows (revoked_by place_archived) and the open invites at one timestamp. Answers {ok, from, archived_now, members_revoked, invites_revoked}, or {ok:false, code:not_found}. Service role only.';
