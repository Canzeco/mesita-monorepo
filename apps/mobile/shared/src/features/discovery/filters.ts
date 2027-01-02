import { FAMILY_PICTURES } from "@/components/family-pictures";
import i18n from "@/lib/i18n/config";

/** THE FILTER BAR (Pato, 2027-01-02, MESITA-8271: "solo eso, All, Premier y
 *  Partners"): three items, a third of the row each, on Home and on Search.
 *  Premier paid to be shown higher; a Partner accepts prepayments. The server
 *  filters. The families left the bars; a place still shows its own in Tags. */
export type Kind = "all" | "premier" | "partner";
export const KINDS = [
  { key: "all", get label() { return i18n.t("home.label.all"); } },
  { key: "premier", get label() { return i18n.t("home.label.premier"); } },
  { key: "partner", get label() { return i18n.t("home.label.partners"); } },
] as const satisfies readonly { key: Kind; label: string }[];

/** What an empty list under a filter says; null for All. */
export function noneOf(kind: Kind): string | null {
  if (kind === "premier") return i18n.t("home.catalog.noPremier");
  return kind === "partner" ? i18n.t("home.catalog.noPartners") : null;
}

/** The lenses a list is ranked by (Pato, MESITA-5176). */
const LENSES = [
  // AN ICON BEFORE EACH WORD (Pato, 2026-11-29, MESITA-5177): the pin and the
  // star the chips wore.
  { key: "nearby", get label() { return i18n.t("home.label.nearby"); }, picture: FAMILY_PICTURES.near },
  { key: "popular", get label() { return i18n.t("home.label.popular"); }, picture: FAMILY_PICTURES.all },
] as const;
export type Lens = (typeof LENSES)[number]["key"];

/** A segment of Home's bar: a lens, or Places, a picked city's list. */
export type BarKey = Lens | "places";
export type Segment = { key: BarKey; label: string; picture: number };

/** PLACES OR NEARBY AND POPULAR, NEVER BOTH (Pato, 2026-12-14, MESITA-6945:
 *  "always either (places) or (nearby and popular) are hidden"). A city reads
 *  Places; a point Nearby · Popular only while `SPLIT_POINT_BAR` (below) is
 *  true. A bar of one segment is not drawn: Social was the second until it
 *  left (Pato, 2027-01-02, MESITA-8234). */
const PLACES: Segment = { key: "places", get label() { return i18n.t("app.label.places"); }, picture: FAMILY_PICTURES.every };
export const CITY_BAR: readonly Segment[] = [PLACES];
/** ONE LIST WHILE THE CATALOG IS THIN (Pato, 2026-12-14, MESITA-6958:
 *  "since i don't yet have enough places"). False: a point reads Places too,
 *  and the server ranks every Home list with the Proximity row (MESITA-7432).
 *  True brings Nearby · Popular back for a point; the server then needs a row for each (discovery-feeds.ts). */
export const SPLIT_POINT_BAR: boolean = false;
export const POINT_BAR: readonly Segment[] = SPLIT_POINT_BAR ? LENSES : CITY_BAR;
/** The lens a point's list asks: the chosen one when the bar is split, else
 *  always the same one, so a remembered or linked Popular opens Places. */
export const pointLens = (lens: Lens): Lens => (SPLIT_POINT_BAR ? lens : "nearby");

/** What Home asks: a lens, or a picked city (MESITA-6912), which ranks with
 *  the Map and City lanes over its circle of `radiusKm`; then the filter. */
export type Question =
  | { rankMode: Lens; kind: Kind }
  | { rankMode: "city"; kind: Kind; radiusKm: number };

/** What Home asks the catalog: the lens times the filter. */
export function questionOf(lens: Lens, kind: Kind): Question {
  return { rankMode: lens, kind };
}

/** A picked city's question (MESITA-6912): no lens, the city's circle. */
export function cityQuestionOf(radiusKm: number, kind: Kind): Question {
  return { rankMode: "city", kind, radiusKm };
}

/** One list per question: the filter is in it, so two filters never share a
 *  seed (MESITA-5176). */
export function questionKey(q: Question): string {
  return `${q.rankMode}:${q.kind}`;
}
