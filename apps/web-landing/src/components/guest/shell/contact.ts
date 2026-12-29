// WRITING TO MESITA: any Contact button calls this, and the one window in the
// shell (ContactWindow) opens: the investors' form on /investors and its
// subpages, Write to Mesita everywhere else (MESITA-8114).
export const CONTACT_EVENT = "mesita:contact";

export function openContact(): void {
  window.dispatchEvent(new Event(CONTACT_EVENT));
}
