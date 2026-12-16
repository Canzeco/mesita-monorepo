// Who paid, as the owner sees it: the guest's name, else the email's local
// part cut to two characters; never the email itself (MESITA-3307).

import { TOMBSTONE_EMAIL_DOMAIN } from "../consumers/tombstone-email.ts";

export function maskGuest(name: string | null | undefined, email: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (n) return n;
  // A closed account has no name; its stand-in email is nobody's (MESITA-4921).
  if ((email ?? "").endsWith(TOMBSTONE_EMAIL_DOMAIN)) return "Deleted guest";
  const local = (email ?? "").split("@")[0].trim();
  if (!local) return "Guest";
  return `${local.slice(0, 2)}•••`;
}
