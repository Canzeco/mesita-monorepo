# Mesita Go: reservations

**State: built and closed (`go_reservations` off, MESITA-8275).** Second door. Pato moved it ahead of the others on 2027-01-02, with a code by text and no email. Read [Mesita Go](mesita-go.md) first. How a reservation works is in [Reservations](../reservations/README.md).

Someone asks for a table with no app, at `go.mesita.ai/reservations?place=<id>`. **No payment and no deposit, ever.** Mesita calls the restaurant, so each request costs a real person's time.

## The screens

Each step is an address of its own (`&step=`), so Back works. What was chosen stays 24 hours in a cookie, for one place at a time. A step whose earlier ones are missing goes back to the first that is.

1. **Day, time and people.** The times are the place's own, up to a month ahead; closed days cannot be picked; 1 to 10 people. The rules are the Reserve page's (`lib/slots.ts`), and the server refuses any other time.
2. **First and last name.** The server needs both.
3. **The phone, then its code.** Six digits by text. Someone already signed in skips both.
4. **One line to read,** "Friday 9 January, 8:00 pm, 4 people", that Mesita will call the restaurant, and one button. Nobody is called before it. It says that up to 30 minutes either side may be booked without asking (`time_window_minutes: 30`, the phone's default), that calls are in test mode when they are, and that the month's requests are used up before the button, not after.
5. **The request's page,** `/reservations/<id>`.

**A request never looks like a table.** Green and "Table held" appear only for a table the place agreed to. Sent, calling, other times, a change asked by the place, refused, cancelled, call failed and expired each have a headline and one next step (`lib/table.ts`). A held table offers "Add to calendar", a file.

## The answer

- **It shows on the request's page and in Mesita App with the same phone number. No text and no email tells it**, and every waiting page says so. The page reads itself again every 10 seconds while the answer is pending, and only while someone is looking.
- **Opening a link never accepts, cancels or claims; a button does.** Cancelling takes two presses. Moving a table is done in the app.
- The page belongs to the account that asked. With no session it asks for the phone's code again. The closed door does not close it for someone still signed in.
- Email, when Mesita has a sender, adds one message per answer, through a queue: one row per reservation and answer, retried by a cron.

## Who the person is

Go's server holds the session in a cookie scripts cannot read, for 24 hours from the code and never longer (`lib/session.ts`). `proxy.ts` renews the access inside those hours. The code is asked through `consumer-go-code-send` and checked with Supabase Auth, then `consumer-phone-signin` makes the account on a first visit, the same one the app opens with that number. "As" and the name, with "Not you?", stand by every signed-in step.

## Limits

- The 10 a month of every guest stay.
- **The door has a daily total of requests, and each place its own,** counted only for requests from Go (`_shared/reservations/go-door.ts`). Pressing twice counts once; a refused request gives its slot back. They replace, for phone accounts, the two-open-requests rule approved for accounts with only an email, which comes with the email code.
- **Codes:** an hourly limit for each visitor's address, before the limits every sign-in code has ([Where a code may go](../sign-in/code-limits.md)).
- All three are in Admin › Settings › Limits. A count that cannot be read refuses.
- **Vercel BotID, Basic,** checks asking for a code, checking it and sending the request. A check that fails reads as a robot, and the page offers the app. Its paths are in `instrumentation-client.ts`.

## Reserve on Mesita Guide

mesita.ai's three Reserve buttons open this page in a new tab, with the place chosen, while the door is open; closed, they ask for the app as before ([the frame](../guest-web/frame.md)).

## Before it opens

1. A real sign-in text reaches a real phone. None has been recorded since the delivery log began.
2. Go's secret is set in Vercel (`mesita-web-go`) and Supabase, as for [Premier](go-premier.md).
3. Calls leave test mode ([Admin and testing](../reservations/admin-and-testing.md)), and one real restaurant answers a real request.
4. On go.mesita.ai itself: a person passes BotID, and the whole path works inside WhatsApp's, Instagram's and Facebook's browsers, on an iPhone and an Android.
5. Auth's per-address limits are looked at: every code checked in Go comes from Go's own servers, so they count together (`rate_limit_verify`, [Auth settings](../operations/auth-settings.md)).
6. The flag is turned on by a migration. Then calls, no-shows and complaints are counted.

## Checks

A request without Go's secret, or with the door closed, calls nobody. The daily and the place's limits hold, and a refused request gives its slot back. No code is sent without the visitor's address. A session ends 24 hours after its code.
