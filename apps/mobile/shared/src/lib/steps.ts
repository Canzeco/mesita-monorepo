import i18n from "@/lib/i18n/config";

/** The header's steps, with the words a screen reader says: "Step 2 of 3:
 *  Paid". `at` counts from 1. */
export function stepsOf(names: readonly string[], at: number): { names: readonly string[]; at: number; spoken: string } {
  return { names, at, spoken: i18n.t("pay.strip.stepOf", { n: at, count: String(names.length), name: names[at - 1] }) };
}
