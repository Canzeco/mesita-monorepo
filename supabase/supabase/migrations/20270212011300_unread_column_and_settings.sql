-- The visiting-hours backfill left in MESITA-8218 and was the only reader and
-- writer of this stamp; no row holds a value. Three stored settings go with it
-- (MESITA-8219): Memo's old persona (not served since MESITA-2338), the
-- reservation reminder switch and the reschedules cap (MESITA-7258). No
-- function reads any of them.
alter table public.place_enrichment drop column if exists visiting_hours_attempted_at;

alter table public.app_config drop constraint if exists app_config_memo_config_check;
update public.app_config
   set memo_config = memo_config - 'instructions',
       reservations_config = (reservations_config - 'reminder' - 'respectAdminOverride')
         #- '{limits,reschedulesPerTicketPerDay}'
 where id = 1;
alter table public.app_config add constraint app_config_memo_config_check
  check (jsonb_typeof(memo_config) = 'object' and jsonb_typeof(memo_config -> 'greeting') = 'string');
alter table public.app_config alter column reservations_config set default '{}'::jsonb;
