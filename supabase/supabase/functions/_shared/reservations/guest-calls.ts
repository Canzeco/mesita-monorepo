// Mesita never phones a guest (Pato, 2026-12-17, MESITA-7235). Every answer
// reaches them as a notification and on their reservation; Mesita phones
// places only. The whole system that rang guests (Outbound to Guest, a2: the
// news, the place's cancellation, the reminder) stays built behind this one
// switch. How it works and how to bring it back: future/guest-calls.md.

/** One object, so a test can open it and pin the dormant path. */
export const guestCalls = { open: false };

/** Why a guest's leg was closed without a ring, for the ticket's log. */
export const NO_GUEST_CALLS = "Mesita does not call guests; told in the app";
