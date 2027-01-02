import { useT } from "@/i18n/useT";

// THE PREPAY BUTTON'S TWO LINES, as on the phone: the word, then "Up to 20%".
// NEVER A FLAT "+20%" (Pato, 2027-01-02, MESITA-8276: "that is a lie"): the
// number is the place's best voucher's, and a smaller one gives less.

/** For the button that holds the two lines. */
export const PREPAY_STACK = "flex-col gap-0";

export function PrepayWords({ pct }: { pct: number }) {
  const t = useT();
  return (
    <>
      <span>{t("guest.search.prepay")}</span>
      <span className="text-ds-caption-1 font-normal tabular-nums">
        {t("guest.search.upToPct", { pct: String(pct) })}
      </span>
    </>
  );
}
