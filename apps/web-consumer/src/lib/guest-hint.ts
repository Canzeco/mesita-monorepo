/** The guest-hint warning (MESITA-5113): the phone's Offers button carries
 *  its own signed-in guest as `?appGuest=` when it opens this page in the
 *  in-app browser sheet. A charge here spends the WEB account's money, so
 *  when the two differ (never when either side is signed out) a charge
 *  warns first instead of silently moving the wrong guest's credit. */
export function guestHintMismatches(webGuestId: string | null, appGuestHint: string | null): boolean {
  return Boolean(webGuestId && appGuestHint && webGuestId !== appGuestHint);
}
