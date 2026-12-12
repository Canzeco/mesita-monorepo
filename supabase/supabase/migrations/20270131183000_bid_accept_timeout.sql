-- MESITA-6765 — An Accept that never finishes frees the bid (money: an Accept
-- charges the guest's card off-session).
--
-- The settle cron now releases a bid's purchase still unpaid 2 minutes after
-- it opened with stripe_error `bid_place:accept_timeout`, after its
-- PaymentIntent was cancelled (bid-charge.ts timeOutBidAccept), so the rule
-- of 20270130061537 puts the bid back to live. This is the belt: an
-- accepting bid whose purchase ended `needs_review` and was never paid (the
-- settle cron gave up on it, or a row from before this change) goes back to
-- live too, or expired past its time, instead of staying accepting for ever
-- (wallet_bids_one_live_idx counts accepting, so the guest could never send
-- another bid, nor cancel this one).
--
-- wallet_bids_expire: re-created from 20270130061537_bid_place_side_release
-- with that one change in its first update.
--
-- Revert: re-run wallet_bids_expire of 20270130061537_bid_place_side_release
-- in a forward migration.

create or replace function public.wallet_bids_expire()
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_expired integer;
  v_accepted integer;
  v_failed integer;
begin
  -- MESITA-6591: a place-side release never fails the bid. MESITA-6765: nor
  -- does a purchase the settle cron gave up on unpaid.
  update public.wallet_bids b
     set status = case when b.expires_at <= now() then 'expired' else 'live' end,
         accepted_place_id = null, accepted_at = null, accepted_bonus_bps = null, bonus_cents = null,
         purchase_id = null, failure_code = null,
         ended_at = case when b.expires_at <= now() then now() end, updated_at = now()
    from public.wallet_purchases p
   where b.status = 'accepting' and p.id = b.purchase_id and p.paid_at is null
     and ((p.status = 'failed' and p.stripe_error like 'bid_place:%') or p.status = 'needs_review');
  update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now()
   where status = 'live' and expires_at <= now();
  get diagnostics v_expired = row_count;
  -- A live bid whose guest closed their account (consumer_id set null) is
  -- taken back: no place can win it (wallet_bid_accept_open), so no place
  -- should read it live.
  update public.wallet_bids set status = 'cancelled', ended_at = now(), updated_at = now()
   where status = 'live' and consumer_id is null;
  update public.wallet_bids b set status = 'accepted', ended_at = now(), updated_at = now()
    from public.wallet_purchases p
   where b.status = 'accepting' and p.id = b.purchase_id
     and (p.status in ('paid', 'refunded', 'partly_refunded') or (p.status = 'needs_review' and p.paid_at is not null));
  get diagnostics v_accepted = row_count;
  update public.wallet_bids b set status = 'failed', failure_code = coalesce(b.failure_code, 'charge_' || p.status),
         ended_at = now(), updated_at = now()
    from public.wallet_purchases p
   where b.status = 'accepting' and p.id = b.purchase_id and p.status in ('failed', 'expired');
  get diagnostics v_failed = row_count;
  return jsonb_build_object('expired', v_expired, 'accepted', v_accepted, 'failed', v_failed);
end;
$function$;
revoke all on function public.wallet_bids_expire() from public, anon, authenticated;
grant execute on function public.wallet_bids_expire() to service_role;
comment on function public.wallet_bids_expire() is
  'MESITA-6542: the expire-bids cron, every minute. MESITA-6591: first, an accepting bid whose purchase was released place-side (failed, never paid, stripe_error bid_place:*, which includes the settle cron''s bid_place:accept_timeout, MESITA-6765) goes back to live, or expired when past its time; MESITA-6765: so does one whose purchase is needs_review and never paid (the settle cron gave up on it). Then live bids at or past expires_at become expired; a live bid whose guest closed their account (consumer_id null) becomes cancelled (not counted); an accepting bid whose purchase was paid becomes accepted, one whose purchase failed or expired becomes failed (failure_code charge_<status>). Answers the three counts (expired, accepted, failed), as before. Service role only.';
