// The one shape of a pending "I run this place" request (MESITA-5909): what
// place-owners.ts shows on a place, and what admin-verifications-list and
// business-verifications-list hand the consoles. The admin console imports
// this type by path (apps/web-admin verifications/actions.ts), so it imports
// nothing and compiles under Deno and under the app's TypeScript alike.

/** One pending request with the guest's own facts. */
export type PendingRequestView = {
  id: string;
  place_id: string;
  consumer_id: string;
  name: string;
  role: string;
  /** The WhatsApp number to write to, E.164 (`+525512345678`) since
   *  MESITA-5909; null on older requests. */
  contact: string | null;
  note: string | null;
  created_at: string;
  phone: string | null;
  instagram_handle: string | null;
  member_number: string | null;
};

/** A pending request in the cross-place queue: its place's name (null when
 *  the place cannot be read) and the wa.me link built from the contact (null
 *  when there is no number to open). */
export type PendingVerification = PendingRequestView & {
  place_name: string | null;
  whatsapp_url: string | null;
  /** The place already has a live owner: approving makes the guest an editor. */
  place_has_owner: boolean;
};
