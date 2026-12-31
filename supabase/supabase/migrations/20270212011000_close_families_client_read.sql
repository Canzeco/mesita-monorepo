-- MESITA-8214: place_families closes to the client roles.
--
-- Every reader uses the service role: over 24 hours on 2026-12-30 the API log
-- showed 35 reads, all with the secret key. Its read policy and the two client
-- grants served nobody. place_tags keeps its own: the guest's place read uses
-- the publishable key.
--
-- Rollback: a follow-up migration that grants select to anon and authenticated
-- and creates the policy again, for select, using (true).

drop policy if exists place_families_select_all on public.place_families;
revoke all on table public.place_families from anon, authenticated;
