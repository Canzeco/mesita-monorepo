-- MESITA-7154: the two report tables MESITA-7148 replaced go.
--
-- Every report is a row of public.reports. Nothing has read or written these
-- since, and MESITA-7175 took the last function that named them (contract-drops)
-- and copied any row written since the first copy. Production held none.

drop table public.place_closed_reports;
drop table public.social_reports;
