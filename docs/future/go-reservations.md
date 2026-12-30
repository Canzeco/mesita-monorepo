# Mesita Go: reservations

**State: approved, not built.** Fifth and last door, after email works. Read [Mesita Go](mesita-go.md) first. How a reservation works today is in [Reservations](../reservations/README.md).

Someone asks for a table with no app. **No payment and no deposit, ever.** Mesita calls the restaurant, so each request costs a real person's time.

## The screens

1. **Day, time and people.** The times are the place's own, closed days cannot be picked, 1 to 10 people.
2. **First and last name.** The server needs both.
3. **Who you are.** Email and code, or the phone.
4. **One line to read,** such as "Friday 9 January, 8:00 pm, 4 people", that Mesita will call the restaurant, and one confirm button. Nothing is called before it.
5. **"Request sent. Not confirmed yet."** When to expect the answer, the address it goes to, and the request's page.

**A request never looks like a table.** The success look appears only for "Table held". Calling, held, other times, refused, cancelled by the place, expired and call failed each have a headline and one action. A held table offers "Add to calendar".

## The answer

- It goes by email, once, through a queue: one row per reservation and answer, retried by a cron. The request's page always shows the current state, so a lost email loses nothing.
- **Opening a link never accepts, cancels or claims; a button does.** Accepting another time or cancelling asks for a code first. The link opens with that time picked and how long it stands; if it is gone, the ones left are shown.
- The link's key is stored hashed and stops working a day after the table's time.

## Limits

- The 10 a month of every guest stay.
- **An account that has only an email, confirmed less than 24 hours ago, may have at most 2 requests open** until one is answered, from whatever app it asks (approved by Pato, 2026-12-30). Phone, Google and Apple are read from Auth's confirmed data. Accounts with one of them, and older ones, keep only the 10 a month.
- A place has a limit of unanswered requests from such new accounts, and the door a daily limit of calls, in Admin. A change of time also calls the place, and counts.
- All of it is counted in the transaction that writes the reservation, with locks in a fixed order. They are checked for the person as soon as they are known, before the last button.

It opens first at a short list of places. Calls, no-shows and complaints are counted. Someone already signed in books in the app.

## Checks

Two guests at the last call of the day, one passes. A third open request from a new email-only account is refused when the function is called directly. A web request without Go's secret is refused. The sender down and back sends one email.
