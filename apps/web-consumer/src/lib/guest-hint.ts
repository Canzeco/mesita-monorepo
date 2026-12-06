/** The guest-hint warning (MESITA-5113): the phone's Offers button carries
 *  its own signed-in guest as `?appGuest=` when it opens this page in the
 *  in-app browser sheet. A charge here spends the WEB account's money, so
 *  when the two differ (never when either side is signed out) a charge
 *  warns first instead of silently moving the wrong guest's credit. */
export function guestHintMismatches(webGuestId: string | null, appGuestHint: string | null): boolean {
  return Boolean(webGuestId && appGuestHint && webGuestId !== appGuestHint);
}

/** The charge the warning holds (MESITA-6058). `hold()` hands the Offers
 *  pane a promise that stays open while the dialog asks, so the pane keeps
 *  its Pay busy and, on Continue, draws the receipt of the purchase that
 *  ran. `confirm(run)` runs the purchase once and answers the held promise
 *  with its outcome (a throw answers `failed`); `cancel()` answers `failed`.
 *  Only one charge is held: a second `hold()` answers the first `failed`, and
 *  a second answer to the same hold does nothing, so a double tap never
 *  charges twice. */
export function createBuyHold<T>(failed: T) {
  let settle: ((outcome: T) => void) | null = null;
  const take = () => {
    const s = settle;
    settle = null;
    return s;
  };
  return {
    hold(): Promise<T> {
      take()?.(failed);
      return new Promise<T>((resolve) => {
        settle = resolve;
      });
    },
    confirm(run: () => Promise<T>): void {
      const s = take();
      if (!s) return;
      let ran: Promise<T>;
      try {
        ran = run();
      } catch {
        s(failed);
        return;
      }
      ran.then(s, () => s(failed));
    },
    cancel(): void {
      take()?.(failed);
    },
  };
}
