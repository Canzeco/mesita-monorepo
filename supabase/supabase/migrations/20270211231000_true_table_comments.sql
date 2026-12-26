-- MESITA-7836: five table comments say what is true on main.
--
-- Comment-only: no table, column, grant, policy or function changes, and no
-- test, script or app reads a table comment.
--
-- What was wrong (production, read-only, 2026-12-25):
--   * place_manual_premier named premier_end_mesita_days, dropped by
--     20261202213700;
--   * place_join_requests named place_verification_approve (dropped by
--     MESITA-7823) and organization_join_decide (gone);
--   * place_members and place_verification_requests named
--     place_verification_approve;
--   * place_settings said six vouchers and Mesita Pay on by default; it has
--     three voucher columns and pay_cards defaults to false.
-- The writer lists below come from a scan of every function body in public
-- and internal for insert / update / delete on each table, plus the Edge
-- Function modules that write them directly on main.
--
-- Lock: comment on table takes SHARE UPDATE EXCLUSIVE for a catalog write;
-- it blocks no read and no write.
--
-- Rollback: a follow-up migration re-applies the previous strings, set by
-- the migrations that created these tables (MESITA-3091, 3103, 3296, 7447).

comment on table public.place_manual_premier is
  'MESITA-3091 / MESITA-3163 Premier Refill: prepaid days lifting a place (tier 1 = 2X, 2 = 5X), never charged as a Subscription. One row per grant; 5X rows run before 2X rows, each tier in grant order, back to back from now. Never deleted: ended = ends_at <= now(), zero-length = ended while queued. Written only by premier_add_days, premier_restack and premier_upgrade_apply. EF-only.';

comment on table public.place_join_requests is
  'MESITA-7447: a person who proved they run a place that already has an owner, asking that owner to let them in. Never a seat. Waiting for 30 days, then it reads as expired. EF-only; written by internal.place_join_ask (through internal.place_verification_grant), answered by place_join_decide, expired by place_transfer, place_transfer_owner and place_close.';

comment on table public.place_members is
  'MESITA-3103 Who runs a place: live = revoked_at null and expires_at > now(). Grants the Business app (profile, Premier, settings) on that place only. Written by internal.place_verification_grant, place_invite_accept, place_join_decide, place_transfer, place_transfer_owner, place_close, place_archive, place_member_leave, place_verification_decide and _shared/business/place-managers.ts. EF-only. MESITA-3093 reads it for Premier take-over.';

comment on table public.place_verification_requests is
  'MESITA-3103 Manual "I run this place" requests: created by place_verification_request_create, pending until staff decide them with place_verification_decide (an approval is stamped by internal.place_verification_grant). One pending per (place, guest). EF-only.';

comment on table public.place_settings is
  'MESITA-3296/3396/3409: the switches of a place, one row per place: the three Prepaid Voucher switches (voucher_200, voucher_1000, voucher_5000), the Mesita Pay switch (pay_cards, default false), and the reservation, payment, bid and staff-off switches added since. EF-only.';
