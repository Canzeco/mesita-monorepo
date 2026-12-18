-- MESITA-7428: a place's likes preview is its three newest shown likes.
-- The score by recency and followers is gone with its three settings: Mesita
-- never reads a follower count, so every like had the same follower term and
-- the newest already won. The trigger, the 15-minute refresh, the reader and
-- the privacy gate are unchanged. Functions and Admin live before this merge
-- read a missing setting as its default, so either order of deploy is safe.

create or replace function internal.place_like_preview_compute(
  p_place_ids uuid[],
  p_now timestamptz default now()
) returns table (place_id uuid, consumer_ids uuid[], liked_ats timestamptz[])
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select r.place_id,
         array_agg(r.consumer_id order by r.rn),
         array_agg(r.created_at order by r.rn)
    from (
      select a.place_id, a.consumer_id, a.created_at,
             row_number() over (
               partition by a.place_id
               order by a.created_at desc, a.consumer_id
             ) as rn
        from public.place_activity a
        join public.consumers c on c.id = a.consumer_id
       where a.place_id = any (p_place_ids)
         and a.kind = 'saved'
         and not a.quiet
         and public.place_like_shown(c)
    ) r
   where r.rn <= 3
   group by r.place_id
$$;

comment on function internal.place_like_preview_compute(uuid[], timestamptz) is
  'MESITA-7428: for each place asked for that has a shown like, its three newest likers in order and when each liked. Writes nothing. p_now is read by nothing.';

drop function if exists internal.place_like_rank(timestamptz, integer, timestamptz, double precision, double precision, double precision);
drop function if exists internal.place_like_ranking_params();

comment on table public.place_like_preview is
  'MESITA-7428: a place''s likes preview: its three newest shown likers in order (consumer_ids), when each liked (liked_ats), and when the row was computed. Recomputed by a trigger on place_activity and by place_recent_likers when older than 15 minutes. EF-only (RLS, no policies; client privileges revoked).';

update public.app_config
   set discovery_config = discovery_config
         #- '{social,halfLifeHours}'
         #- '{social,followerCap}'
         #- '{social,unknownFollowers}'
 where id = 1;
