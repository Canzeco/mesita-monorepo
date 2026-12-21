-- MESITA-6169 — every foreign key to consumers or auth.users is classified.
--
-- Closing a guest account (delete-history-free.ts) keeps history, deletes
-- personal rows, scrubs or nulls the rest. A new table that points at a guest
-- is a new row in one of those lists, or this fails. The same list is pinned
-- to the TypeScript lists by delete-history-free.test.ts.

begin;

create extension if not exists pgtap with schema public;

select plan(2);

select is(
  (select coalesce(array_agg(f.k order by f.k collate "C"), '{}'::text[]) from (
     select c.conrelid::regclass::text || '.' || a.attname as k
       from pg_constraint c
       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f'
        and c.confrelid in ('public.consumers'::regclass, 'auth.users'::regclass)
        and c.connamespace = 'public'::regnamespace
   ) f),
  array[
    'admin_operator_events.actor_user_id',
    'app_config.updated_by',
    'bid_interest.consumer_id',
    'business_profiles.user_id',
    'business_search_attempts.account_id',
    'commerce_refunds.consumer_id',
    'consumer_analytics_events.consumer_id',
    'consumer_bill_closures.consumer_id',
    'consumer_calendar_feeds.consumer_id',
    'consumer_instagram.consumer_id',
    'consumer_instagram_claims.consumer_id',
    'consumer_notifications.consumer_id',
    'consumer_push_tokens.consumer_id',
    'consumer_saved_addresses.consumer_id',
    'consumer_stripe_customers.consumer_id',
    'consumer_suspensions.consumer_id',
    'consumers.id',
    'funnel_events.user_id',
    'partners.consumer_id',
    'pay_bills.consumer_id',
    'pay_codes.consumer_id',
    'payees.consumer_id',
    'place_activity.consumer_id',
    'place_creation_attempts.consumer_id',
    'place_creation_payments.consumer_id',
    'place_enrichment_runs.actor_user_id',
    'place_events.consumer_id',
    'place_handovers.owner_id',
    'place_invites.accepted_by',
    'place_invites.invited_by',
    'place_join_requests.consumer_id',
    'place_members.consumer_id',
    'place_open_events.consumer_id',
    'place_requests.consumer_id',
    'place_shares.consumer_id',
    'place_transfer_counts.owner_id',
    'place_verification_codes.consumer_id',
    'place_verification_requests.consumer_id',
    'place_verification_sends.consumer_id',
    'premier_refill_purchases.consumer_id',
    'reports.consumer_id',
    'reports.member_id',
    'reports.reported_id',
    'reservations.consumer_id',
    'share_codes.consumer_id',
    'share_signups.consumer_id',
    'share_signups.sharer_id',
    'social_blocks.blocked_id',
    'social_blocks.consumer_id',
    'store_transactions.consumer_id',
    'super_admins.added_by',
    'super_admins.user_id',
    'wallet_bids.consumer_id',
    'wallet_dispute_holds.consumer_id',
    'wallet_entries.consumer_id',
    'wallet_gifts.recipient_id',
    'wallet_gifts.sender_id',
    'wallet_loyalty_cards.consumer_id',
    'wallet_payments.consumer_id',
    'wallet_purchases.consumer_id'
  ]::text[],
  'every foreign key to consumers or auth.users is classified in delete-history-free.ts'
);

select is(
  (select count(*)::int from pg_constraint c
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and c.conrelid in ('public.reservations'::regclass, 'public.pay_bills'::regclass,
                         'public.consumer_bill_closures'::regclass, 'public.wallet_loyalty_cards'::regclass)
      and c.confrelid in ('public.consumers'::regclass, 'public.places'::regclass)
      and c.confdeltype <> 'r'),
  0,
  'history tables never cascade away from a guest or a place'
);

select * from finish();
rollback;
