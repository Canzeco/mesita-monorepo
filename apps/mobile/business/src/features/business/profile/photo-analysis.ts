// The web's src/lib/photo-analysis.ts on the phone (MESITA-7585), the same
// reader line for line, so the photo viewer says what the web says.
//
// A photo's Enrich description, read into its parts (MESITA-7570). The
// Analysis prompt answers in tagged lines, "VERDICT: white", "KIND: dish",
// "QUALITY: 4", "LIGHT: night", "SHAPE: tall", "SHOWS: …" (render/src/images.ts);
// the photo viewer shows SHOWS as the caption and the rest as a short table.
// A description with no tags (an older free-text one) comes back as the
// caption alone.

export type PhotoVerdict = "white" | "gray" | "black";

export type PhotoAnalysis = {
  /** What the photo shows, one sentence; the whole text when untagged. */
  shows: string;
  kind: string | null;
  /** 1 to 5. */
  quality: number | null;
  light: string | null;
  shape: string | null;
  verdict: PhotoVerdict | null;
  /** Why it was graded down; null when the model wrote "-". */
  why: string | null;
};

const TAG = /^([A-Z][A-Z_ -]*):\s*(.*)$/;

const clean = (v: string | undefined): string | null => {
  const s = (v ?? "").trim();
  return s && s !== "-" ? s : null;
};

export function readPhotoAnalysis(text: string | null | undefined): PhotoAnalysis | null {
  const raw = (text ?? "").trim();
  if (!raw) return null;
  const tags: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const m = TAG.exec(line.trim());
    if (m) tags[m[1].trim()] = m[2];
  }
  if (Object.keys(tags).length === 0) {
    return { shows: raw, kind: null, quality: null, light: null, shape: null, verdict: null, why: null };
  }
  const q = Number.parseInt(tags.QUALITY ?? "", 10);
  const v = clean(tags.VERDICT)?.toLowerCase();
  return {
    shows: clean(tags.SHOWS) ?? "",
    kind: clean(tags.KIND)?.toLowerCase() ?? null,
    quality: Number.isFinite(q) && q >= 1 && q <= 5 ? q : null,
    light: clean(tags.LIGHT)?.toLowerCase() ?? null,
    shape: clean(tags.SHAPE)?.toLowerCase() ?? null,
    verdict: v === "white" || v === "gray" || v === "black" ? v : null,
    why: clean(tags.WHY),
  };
}
