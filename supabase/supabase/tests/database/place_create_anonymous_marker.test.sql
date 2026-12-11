-- MESITA-6630 — a place_creation_payments row names the door that opened it.
-- Only place_create_open's p_anonymous (the guest web's anonymous Add a
-- place) marks a row; the signed path never does; a marked row never names a
-- guest; and a deleted guest's row (consumer_id ON DELETE SET NULL) stays
-- unmarked, so consumer-place-create-anonymous-get never serves it. Unwanted
-- writes rule (MVP).

begin;

create extension if not exists pgtap with schema public;

select plan(9);

insert into auth.users (id) values ('00000000-0000-4000-8000-000000006630');
insert into public.consumers (id) values ('00000000-0000-4000-8000-000000006630');

-- ━━━ The column and the one function ━━━
select col_not_null('public', 'place_creation_payments', 'anonymous', 'place_creation_payments.anonymous is not null');
select col_default_is('public', 'place_creation_payments', 'anonymous', 'false', 'place_creation_payments.anonymous defaults to false');
select is(
  (select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'place_create_open'),
  1,
  'place_create_open is one function, no overload'
);

-- ━━━ The signed path never marks a row ━━━
select is(
  (select (r -> 'row' ->> 'anonymous')::boolean
     from place_create_open('00000000-0000-4000-8000-000000006630', 'g_6630_signed', 'Signed', 1000, false) r),
  false,
  'a signed start (no p_anonymous) opens an unmarked row'
);

-- ━━━ The anonymous door marks its row ━━━
select is(
  (select array[(r -> 'row' ->> 'anonymous'), coalesce(r -> 'row' ->> 'consumer_id', 'null')]
     from place_create_open(p_consumer_id := null, p_google_place_id := 'g_6630_anon', p_name := 'Anon',
                            p_amount_cents := 1000, p_livemode := false, p_anonymous := true) r),
  array['true', 'null'],
  'the anonymous door opens a marked row with no guest'
);

-- ━━━ A marked row never names a guest ━━━
select throws_ok(
  $$select place_create_open(p_consumer_id := '00000000-0000-4000-8000-000000006630', p_google_place_id := 'g_6630_bad',
                             p_name := 'Bad', p_amount_cents := 1000, p_livemode := false, p_anonymous := true)$$,
  '22023', null,
  'place_create_open refuses a guest with p_anonymous'
);
select throws_ok(
  $$insert into public.place_creation_payments (consumer_id, google_place_id, amount_cents, livemode, anonymous)
    values ('00000000-0000-4000-8000-000000006630', 'g_6630_bad2', 1000, false, true)$$,
  '23514', null,
  'the table refuses a marked row that names a guest'
);

-- ━━━ A deleted guest's row is null but stays unmarked ━━━
delete from public.consumers where id = '00000000-0000-4000-8000-000000006630';
select is(
  (select array[coalesce(consumer_id::text, 'null'), anonymous::text] from public.place_creation_payments
    where google_place_id = 'g_6630_signed'),
  array['null', 'false'],
  'a deleted guest''s row has consumer_id null and is not marked anonymous'
);
select is(
  (select count(*)::int from public.place_creation_payments
    where google_place_id like 'g_6630_%' and consumer_id is null and anonymous),
  1,
  'only the anonymous door''s row is marked'
);

select * from finish();
rollback;
