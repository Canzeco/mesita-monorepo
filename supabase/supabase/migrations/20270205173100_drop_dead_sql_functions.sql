-- MESITA-7273: two drops earlier migrations promised and never made.
--
-- pay_bill_unreceive: 20270201170000_pay_bill_guest_then_waiter (MESITA-7096)
-- left it with no caller ("a later migration drops them"). The received_*
-- columns stay: live pay_bill_* functions still name them.
--
-- consumer_push_send_claim(uuid, uuid, text): 20270126091500 (MESITA-5723)
-- kept it only for the functions deployed before consumer_push_event_claim,
-- "dropped by a later migration once this deploy is live". Every sender on
-- main calls consumer_push_event_claim. The reservation_id and outcome
-- columns stay for the rows written before.

drop function if exists public.pay_bill_unreceive(uuid, uuid, timestamptz);
drop function if exists public.consumer_push_send_claim(uuid, uuid, text);
