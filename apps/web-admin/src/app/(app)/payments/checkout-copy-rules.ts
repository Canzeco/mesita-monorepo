// The checkout copy card's own arithmetic (MESITA-5653), apart from the
// server actions in checkout-copy.ts because a "use server" file exports
// actions only. Nothing here is a rule about what a line may hold: those are
// the server's (_shared/wallet/checkout-copy.ts) and the card shows its
// refusal as written. This file decides only what a save sends, which field a
// refusal names, and what the card holds after a 409.

/** The lines of the `checkout_copy` section, in the order the card shows them. */
export const COPY_LINES = ["no_refund", "invoice", "staff_refund", "place_no_refund"] as const;
export type CopyLine = (typeof COPY_LINES)[number];
export const COPY_LANGS = ["en", "es"] as const;
export type CopyLang = (typeof COPY_LANGS)[number];

type Line = Record<CopyLang, string>;
export type CheckoutCopy = {
  /** The statement that credits are not refundable. */
  no_refund: Line;
  /** "Need an invoice? Ask the restaurant directly." */
  invoice: Line;
  /** MESITA-5649: what a place's owner reads where a refund of a voucher
   *  purchase would be (the Business Console's voucher row, and the 403
   *  staff_only refusal): Mesita makes those. */
  staff_refund: Line;
  /** MESITA-5670: the no-refunds line for what a place pays Mesita (adding a
   *  place, Premier Pro and Max, an upgrade, a renewal). */
  place_no_refund: Line;
};
export type CheckoutCopyChanges = { [K in CopyLine]?: Partial<Line> };

/** One text box: a line in a language. */
export type CopyField = `${CopyLine}.${CopyLang}`;
export const COPY_FIELDS: readonly CopyField[] = COPY_LINES.flatMap((line) => COPY_LANGS.map((lang) => `${line}.${lang}` as const));

/** The section as the server answered it, or null when a line is missing or
 *  not text: the card then says it could not load, and saves nothing. */
export function readCheckoutCopy(raw: unknown): CheckoutCopy | null {
  if (!raw || typeof raw !== "object") return null;
  const out = {} as CheckoutCopy;
  for (const line of COPY_LINES) {
    const langs = (raw as Record<string, unknown>)[line];
    if (!langs || typeof langs !== "object") return null;
    const en = (langs as Record<string, unknown>).en;
    const es = (langs as Record<string, unknown>).es;
    if (typeof en !== "string" || typeof es !== "string") return null;
    out[line] = { en, es };
  }
  return out;
}

/** The server's length bound for one line, or null when it sent none. */
export function readMaxChars(raw: unknown): number | null {
  return typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : null;
}

/** Characters as a reader counts them, the way the server does: code points,
 *  after trimming. */
export function copyLength(text: string): number {
  return [...text.trim()].length;
}

/** The lines a save sends: only the boxes whose text differs from what is
 *  stored, as typed. The server trims, so white space around a stored line is
 *  not a change. An emptied box IS sent: the server refuses it by name. */
export function checkoutCopyChanges(draft: CheckoutCopy, saved: CheckoutCopy): CheckoutCopyChanges {
  const changes: CheckoutCopyChanges = {};
  for (const line of COPY_LINES) {
    for (const lang of COPY_LANGS) {
      if (draft[line][lang].trim() !== saved[line][lang]) (changes[line] ??= {})[lang] = draft[line][lang];
    }
  }
  return changes;
}

/** The payload of `changes`, rebuilt from the section's own lines and
 *  languages: a key the section does not own cannot ride along. */
export function copyPayload(changes: CheckoutCopyChanges): CheckoutCopyChanges {
  const out: CheckoutCopyChanges = {};
  for (const line of COPY_LINES) {
    for (const lang of COPY_LANGS) {
      const v = changes[line]?.[lang];
      if (typeof v === "string") (out[line] ??= {})[lang] = v;
    }
  }
  return out;
}

/** Why a save cannot be sent, or null when it can (MESITA-5887). A save
 *  carries the `updatedAt` the card loaded; without it the server could not
 *  tell a stale page, and the save would write over a line someone saved
 *  since. The card refuses it before sending, and so does the action. */
export function noStampRefusal(stamp: string | null | undefined): string | null {
  return typeof stamp === "string" && stamp.trim()
    ? null
    : "Nothing was saved: this card does not know when the configuration was last saved, so it cannot tell whether someone saved since. Reload, then save again.";
}

/** The box a refusal is about. The server names it first
 *  ("no_refund.es must not be empty"); a refusal that names none (a bad
 *  stamp, a failed read) belongs to the whole card. */
export function refusedField(error: string): CopyField | null {
  return COPY_FIELDS.find((f) => error.startsWith(`${f} `)) ?? null;
}

/** What the card holds after a 409, once it has read the section again.
 *  `loaded` is what the card held as stored, `fresh` what is stored now. A box
 *  the admin did not touch shows the stored line. A box the admin did touch
 *  keeps the typed text; when the stored line under it moved too, the box is
 *  listed in `moved`, so the card can show the line a second save would write
 *  over. */
export function afterConflict(
  draft: CheckoutCopy,
  loaded: CheckoutCopy,
  fresh: CheckoutCopy,
): { draft: CheckoutCopy; moved: CopyField[] } {
  const next = structuredClone(fresh);
  const moved: CopyField[] = [];
  for (const line of COPY_LINES) {
    for (const lang of COPY_LANGS) {
      if (draft[line][lang].trim() === loaded[line][lang]) continue;
      next[line][lang] = draft[line][lang];
      if (fresh[line][lang] !== loaded[line][lang] && draft[line][lang].trim() !== fresh[line][lang]) moved.push(`${line}.${lang}`);
    }
  }
  return { draft: next, moved };
}
