// The rows of Translation and what the page does with them (MESITA-7421).

export type Audience = "consumers" | "guest" | "wallet" | "business" | "service" | "go";
export type Language = "en" | "es-MX";
/** The text on screen, the one the app shipped with, and when an admin saved over it. */
type TextCell = { value: string | null; original: string | null; savedAt: string | null };
export type TextRow = {
  app: string;
  key: string;
  en: TextCell;
  es: TextCell;
  /** False: a plural form only Spanish has, beside English's. */
  ownEnglish: boolean;
  englishChanged: boolean;
};
export type TextChange = { app: string; key: string; language: Language; value: string | null; savedAt: string | null };
export type Draft = { app: string; key: string; value: string | null; problem: string | null };

/** What the page holds unsaved: a new text, or null to reset. */
export type Edits = Readonly<Record<string, string | null>>;

export const rowId = (r: { app: string; key: string }) => `${r.app} ${r.key}`;
export const editId = (r: { app: string; key: string }, language: Language) => `${rowId(r)} ${language}`;
const cellOf = (r: TextRow, language: Language) => (language === "en" ? r.en : r.es);

/** The text in the box: the unsaved one, else the one on screen. */
export function shownText(r: TextRow, language: Language, edits: Edits): string {
  const id = editId(r, language);
  const cell = cellOf(r, language);
  return (id in edits ? edits[id] ?? cell.original : cell.value) ?? "";
}

/** The edits once a box holds `value`: typing the text back is no edit. */
export function withEdit(edits: Edits, r: TextRow, language: Language, value: string | null): Edits {
  const id = editId(r, language);
  const cell = cellOf(r, language);
  const next = { ...edits, [id]: value };
  if (value === null ? cell.savedAt === null : value === (cell.value ?? "")) delete next[id];
  return next;
}

/** The save's body: each edit with the stamp the page read. */
export function changesOf(rows: readonly TextRow[], edits: Edits): TextChange[] {
  return rows.flatMap((r) =>
    (["en", "es-MX"] as const).flatMap((language) => {
      const id = editId(r, language);
      return id in edits ? [{ app: r.app, key: r.key, language, value: edits[id], savedAt: cellOf(r, language).savedAt }] : [];
    }),
  );
}

export type TextFilter = "all" | "missing" | "changed" | "same" | "edited";
export const TEXT_FILTERS: readonly { key: TextFilter; label: string; has: (r: TextRow) => boolean }[] = [
  { key: "all", label: "All", has: () => true },
  { key: "missing", label: "Missing", has: (r) => r.es.value === null },
  { key: "changed", label: "English changed", has: (r) => r.englishChanged },
  { key: "same", label: "Same as English", has: (r) => r.es.value !== null && r.es.value === r.en.value },
  { key: "edited", label: "Edited", has: (r) => (r.ownEnglish && r.en.savedAt !== null) || r.es.savedAt !== null },
];

const APP_LABEL: Record<string, string> = { phone: "Mesita App", wallet: "Mesita Wallet", web: "Mesita Guide", place: "Place page", business: "Business app", service: "Waiter page", go: "Mesita Go", checkout: "Checkout" };

type TextSection = { id: string; app: string; label: string };

/** The part of the app a text is in: its key's first word. The place page's
 *  keys are flat, so it is one section. */
export function sectionOf(r: TextRow): TextSection {
  const app = APP_LABEL[r.app] ?? r.app;
  const part = r.key.includes(".") ? r.key.split(".")[0] : null;
  if (!part) return { id: r.app, app, label: app };
  const words = part.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return { id: `${r.app}.${part}`, app, label: words[0].toUpperCase() + words.slice(1) };
}

/** Every section once, in the order the texts come. */
export function sectionsOf(rows: readonly TextRow[]): TextSection[] {
  return [...new Map(rows.map((r) => [sectionOf(r).id, sectionOf(r)])).values()];
}
