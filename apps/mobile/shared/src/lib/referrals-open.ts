/** REFERRALS ARE CLOSED (MESITA-7215, Pato 2026-12-17): not in the MVP; Pato
 *  runs them by hand. The server's `genesis_partners` is off too, so every
 *  partner door answers not_available and no checkout shows a code field.
 *  False, Me draws no Referrals box and /me/partners goes to Me. To bring
 *  them back: switch the flag on, set this to true, and its twin in
 *  apps/web-landing/src/lib/referrals-open.ts. */
export const REFERRALS_OPEN: boolean = false;
