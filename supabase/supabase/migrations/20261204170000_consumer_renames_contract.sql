-- MESITA-5453 7c (MESITA-5513): the one-PR names of 7a (MESITA-5509, #5419)
-- go. Every caller uses consumer_stripe_customers, consumer_suspensions,
-- consumer_bill_closures, consumer_bill_closed and consumer_code_generate.

drop view public.premier_customers;
drop view public.guest_suspensions;
drop view public.guest_ticket_closures;
drop function public.guest_ticket_closed(uuid, uuid, timestamptz);
drop function public.generate_consumer_code();
