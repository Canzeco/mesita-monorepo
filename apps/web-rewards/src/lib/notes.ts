// The one sentence the page's address may ask for. A plain module: the server
// checks the address and the page draws the words.

export const NOTE_WORDS = { google: "signIn.google", closed: "signIn.closed", unsaved: "signIn.unsaved", linked: "connect.linked", taken: "connect.taken", wallet: "wallet.failed" } as const;
export type Note = keyof typeof NOTE_WORDS;
export const isNote = (v: unknown): v is Note => typeof v === "string" && Object.hasOwn(NOTE_WORDS, v);
