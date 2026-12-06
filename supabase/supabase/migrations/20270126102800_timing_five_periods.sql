-- Timing is five periods (MESITA-6217). Pato, 2026-12-06: "only p0 to p4, but
-- use **4 instead". It drops p5 and swaps the cubes for the fourth powers:
-- p1 +1 (1 h), p2 +2 … +17 (16 h), p3 +18 … +98 (81 h), p4 +99 … +354
-- (256 h, cycling past the week). Each period is worth 1/5.
--
-- discovery_availability reads the spans from discovery_timing_periods() and
-- divides by 1 + their count, so only the span list changes.
-- TS twins: local-time.ts TIMING_PERIOD_HOURS and the admin's catalog.ts
-- (timing-weights.test.ts pins them).

create or replace function public.discovery_timing_periods()
 returns int[]
 language sql
 immutable
 set search_path to 'public'
as $function$
  select array[1, 16, 81, 256]::int[];
$function$;

comment on function public.discovery_timing_periods() is
  'MESITA-6217: hours in each Timing period after this hour, p1 to p4 (the fourth powers 1 to 4). p0 is this hour, read as open or closed. Twin of local-time.ts TIMING_PERIOD_HOURS. Service role only.';
