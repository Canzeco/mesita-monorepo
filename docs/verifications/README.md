# Verifications

Verification is how someone proves they run a place before Mesita gives them a seat on it ([Managers](../managers/README.md)). Anyone signed in to Mesita Business with Google can find a place and say "this is my place"; that is a **claim**. A claim succeeds in one of two ways. **The call**: Mesita phones the number on the place's listing and says a 6-digit code; whoever is at the place types it in and runs the place at once. **The hand check**: the person sends their name, role and WhatsApp number, a person at Mesita writes to them, and Mesita staff approve or reject the request on the place's Admin page.

Either proof ends in the same SQL function, `internal.place_verification_grant`, which writes the seat. The first approved claim on a place becomes its **owner**; a claim on a place that already has an owner **asks that owner** and opens nothing ([Asking to join](../managers/joining-and-handing-over.md#asking-to-join)). For a place someone else owns the claim screen says whose it is (their email, masked) and offers Ask to join, the same call, and Report to Mesita, the hand check with a note filled in. Real phone calls are behind the feature flag `claim_calls_live`; while it is off, no one is dialled, every claim goes to the hand check, and only Mesita staff can claim with the test code 123456.

A claim can start in the Business console's search, from a deep link, or from the guest app ("Claim this business" on a place). Staff see every waiting hand check in the admin console's Verifications page and decide each on the place's Admin page in Business. The tables are `place_verification_codes` (the live call codes), `place_verification_sends` (the call log behind the daily limits) and `place_verification_requests` (the hand checks), all Edge-Function-only.

## Topics

- [The claim screens](the-claim-screens.md)
- [The call to the place](the-call.md)
- [The hand check](the-hand-check.md)
- [Reviewing requests](reviewing-requests.md)
- [What an approval writes](approval.md)
- [Claims from the guest app](from-the-guest-app.md)
