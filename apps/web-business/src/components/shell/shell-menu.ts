// The side menu's shapes, shared by BusinessShell's `menu()` and the pieces
// that draw it (Selectors, RailRow, PhoneTop).

import type { Icon } from "@phosphor-icons/react";
import type { SeatRole } from "@/lib/roles";

/** The side menu's id, for the phone menu button's aria-controls. */
export const MENU_ID = "business-menu";

export type ShellPlace = {
  id: string;
  name: string | null;
  photo: string | null;
  role: SeatRole | null;
  /** MESITA-5865: whether the place is onboarded as business-identity-get
   *  answered it (placeOnboarded), so the menu is right from the first frame. */
  onboarded?: boolean;
  /** MESITA-7443: the organization that holds it; null in none. */
  organizationId?: string | null;
};

/** MESITA-7443; drawn by its initials, never a logo (MESITA-7453). */
export type ShellOrganization = { id: string; name: string; offered?: boolean };

/** Who is signed in: Google's name and the email, for the Account row's initials (MESITA-7466). */
export type ShellPerson = { name: string | null; email: string | null };

/** One row of a selector's list (MESITA-7500). `note`: Yours, or your role
 *  there; with `news` it is something waiting for you (Offer). */
export type Choice = { id: string; name: string; href: string; current: boolean; note?: string | null; news?: boolean };

/** One organization's places in the place selector's list (MESITA-7465).
 *  `name` null: places in no organization, listed with no heading. */
export type PlaceGroup = { key: string; name: string | null; places: (Choice & { photo: string | null })[] };

/** `href` null: there is no place yet, so the row is drawn greyed, not a link.
 *  `locked` (MESITA-7102): the page waits for payments, so the row wears a
 *  padlock; it stays a link, to the page that says how to open it. */
export type Row = { key: string; label: string; icon: Icon; href: string | null; active: boolean; dot?: string; badge?: string; live?: number; locked?: boolean; /** Initials in place of the icon: the Account row (MESITA-7466). */ face?: string };

/** The Places row: the current place, or plain Places without one. */
export type Switcher = { href: string; active: boolean; name: string; photo: string | null; role: string | null; hasPlace: boolean; };
