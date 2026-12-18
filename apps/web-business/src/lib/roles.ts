import { word } from "@/i18n/word";
// A place's team roles as the console names them (MESITA-6944): one owner,
// editors and viewers. Product words, so they stay English in every language.
export type SeatRole = "owner" | "editor" | "viewer";

export const ROLE_LABEL: Record<SeatRole, string> = { get owner() { return word("common.label.owner"); }, get editor() { return word("common.label.editor"); }, get viewer() { return word("common.label.viewer"); } };

/** The owner first, then editors, then viewers. */
export const ROLE_ORDER: Record<SeatRole, number> = { owner: 0, editor: 1, viewer: 2 };

/** A seat's label, or null for no seat. */
export function roleLabel(role: SeatRole | null | undefined): string | null {
  return role ? ROLE_LABEL[role] : null;
}
