-- MESITA-8192 — closing a guest's account still deletes their Rewards rows.
--
-- The Edge Function that closes an account no longer names the Rewards tables,
-- so MESITA-8169 can drop them. A guest with history keeps their consumers row
-- (deleted_at is set), so nothing cascades: without this trigger their cards,
-- their visits and the phones holding a pass (reward_pass_devices, a push token
-- each) would stay. A guest with no history is deleted, and the keys cascade.
--
-- Deleting a card takes its events and phones with it (on delete cascade).
-- Safe beside the function live today: it deletes the same rows and then finds
-- none. Each table is looked up first, so dropping the tables can never make an
-- account impossible to close.
--
-- UNDO: drop trigger consumers_close_drops_reward_rows on public.consumers;
--       drop function internal.consumer_close_drops_reward_rows();
-- Rows already deleted do not come back, as with any closed account.

create function internal.consumer_close_drops_reward_rows()
 returns trigger
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
begin
  if to_regclass('public.reward_memberships') is not null then
    delete from public.reward_memberships where consumer_id = new.id;
  end if;
  if to_regclass('public.place_visits') is not null then
    delete from public.place_visits where consumer_id = new.id;
  end if;
  return null;
end;
$function$;
revoke all on function internal.consumer_close_drops_reward_rows() from public, anon, authenticated;
comment on function internal.consumer_close_drops_reward_rows() is
  'MESITA-8192: when a guest''s account is closed (consumers.deleted_at is set), deletes their Rewards cards, events, pass phones and visits. MESITA-8169 drops it with the tables.';

create trigger consumers_close_drops_reward_rows
  after update of deleted_at on public.consumers
  for each row when (new.deleted_at is not null)
  execute function internal.consumer_close_drops_reward_rows();
