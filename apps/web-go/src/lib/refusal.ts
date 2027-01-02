/** Why a form stayed where it was: a catalog key, the field it is about, and
 *  where to go instead. `at` marks each try as new. */
export type Refusal = { key: string; values?: Record<string, unknown>; fallback?: string; field?: string; link?: string; at: number } | null;

/** A texted code's length (Supabase Auth). */
export const CODE_DIGITS = 6;
