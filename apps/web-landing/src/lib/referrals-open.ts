/** REFERRALS ARE CLOSED (MESITA-7215, Pato 2026-12-17): not in the MVP; Pato
 *  runs them by hand. False, the menu has no Referrals, Add has no pill, the
 *  sitemap does not list it, and /referrals and /r/<CODE> go on to Add. The
 *  checkouts' code field follows the server's `genesis_partners`, off too. To
 *  bring them back: switch the flag on, set this to true, and its twin in
 *  apps/mobile/shared/src/lib/referrals-open.ts. */
export const REFERRALS_OPEN: boolean = false;
