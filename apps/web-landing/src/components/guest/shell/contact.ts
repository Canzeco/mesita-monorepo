// WRITING TO MESITA: any Contact button calls this, and the one window in the
// shell (ContactWindow) opens: the investors' form, or Write to Mesita.
export const CONTACT_EVENT = "mesita:contact";

export type ContactKind = "general" | "investor";

export function openContact(kind: ContactKind = "general"): void {
  window.dispatchEvent(new CustomEvent(CONTACT_EVENT, { detail: kind }));
}
