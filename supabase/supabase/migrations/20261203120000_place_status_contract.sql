-- MESITA-5450 4d: the contract half. Since #5406 every writer and reader
-- uses status / content_status / business_status (the Edge Functions through
-- the place door and reader, which keep the old names as JSON field names),
-- so the old columns, the trigger that kept them equal and the place_managers
-- pass-through view go.

drop trigger places_0_status_sync on public.places;
drop function public.places_status_sync();

CREATE OR REPLACE FUNCTION public.pulsing_off_disables_the_place()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.business_status in ('CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY')
     and (tg_op = 'INSERT' or old.business_status is distinct from new.business_status)
     and new.status = 'active' then
    new.status := 'paused';
  end if;
  return new;
end;
$function$;

drop trigger pulsing_off_disables_the_place on public.places;
create trigger pulsing_off_disables_the_place before insert or update of business_status on public.places
  for each row execute function public.pulsing_off_disables_the_place();

-- contract-drop-ok: unused since #5406 the Edge Functions read and write these through place-doc.ts / place-read.ts (status columns, aliased back to the old JSON names) or alias them; the base word "state" is a JSON field, not the column
alter table public.places drop column state;
-- contract-drop-ok: unused since #5406 content_state is read as content_state:content_status and written as content_status; the base mentions are JSON fields and the enum type
alter table public.places drop column content_state;
-- contract-drop-ok: unused since #5406 business_state is read as business_state:business_status and written as business_status; the base mentions are JSON fields
alter table public.places drop column business_state;

alter table public.places
  alter column status set default 'active'::public.place_state,
  alter column content_status set default 'generating'::public.content_state;

-- contract-drop-ok: unused no Edge Function reads or writes place_managers since #5405 (place_members)
drop view public.place_managers;
