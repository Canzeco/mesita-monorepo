import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";

type MenuKind = "image" | "pdf" | "drive";

type Nutrition = {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
};

/** The word under a menu's name. */
function menuKindLabel(kind: MenuKind): string {
  if (kind === "image") return i18n.t("place.label.image");
  if (kind === "pdf") return "PDF";
  return "Google Drive";
}

/** Kilocalories, then protein, carbs and fat, in the guest's language
 *  (MESITA-5954). A missing estimate prints nothing. */
export function nutritionLine(n: Nutrition | null | undefined): string | null {
  if (!n) return null;
  const kcal = new Intl.NumberFormat(guestTag()).format(Math.round(n.kcal));
  return i18n.t("place.menu.nutrition", { kcal, protein: Math.round(n.proteinG), carbs: Math.round(n.carbsG), fat: Math.round(n.fatG) });
}

/** Image menus count pages. A Drive file says it is a reference preview. */
export function menuMeta(kind: MenuKind, pages: number | null): string {
  if (kind === "image") {
    const n = pages && pages > 0 ? pages : 1;
    return `${menuKindLabel(kind)} · ${n === 1 ? "1 page" : `${n} pages`}`;
  }
  if (kind === "drive") return "Google Drive · reference preview";
  return pages && pages > 0 ? (pages === 1 ? "PDF · 1 page" : `PDF · ${pages} pages`) : "PDF";
}
