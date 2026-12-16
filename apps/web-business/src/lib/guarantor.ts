// The guarantor of a place's Commerce account (MESITA-7125), as Business reads
// it (business-payments-get, `guarantor`): the person who signs the Credit
// Account beside the owner, when its text asks for one. Today's text asks for
// none, so nothing here shows.

export type Guarantor = {
  state: "needs_contract" | "none" | "invited" | "signed";
  invited_at: string | null;
  signed_at: string | null;
  legal_name: string | null;
};

const STATES = ["needs_contract", "none", "invited", "signed"];

/** null when no guarantor is asked for, and for an older server or a failed
 *  read: the page then asks for nothing, and the server still refuses. */
export function readGuarantor(v: unknown): Guarantor | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (o.required !== true || !STATES.includes(String(o.state))) return null;
  const text = (x: unknown) => (typeof x === "string" ? x : null);
  return { state: o.state as Guarantor["state"], invited_at: text(o.invited_at), signed_at: text(o.signed_at), legal_name: text(o.legal_name) };
}
