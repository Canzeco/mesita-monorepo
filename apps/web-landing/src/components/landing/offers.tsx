import { pct } from "@/lib/credit-terms";
import { OFFER_NUMBERS } from "@/lib/offer-numbers";
import { numberWord } from "@/lib/number-word";
import { LANDING_WORDS, type LandingLang } from "@/components/landing/words";

// 🦚 Core § 4, Credits Mechanisms (Vouchers) (MESITA-5126): what the app sells. ONE PACKAGE
// FOR EVERY PLACE (MESITA-5134): the same two vouchers everywhere (Small and
// Big, MESITA-6667; Medium is off sale), read from
// OFFER_NUMBERS (the twin of the
// `cashback_defaults` row). No credit back on bills: cashback is off in the
// MVP (MESITA-5145).
// Every reward is credit: there are no discounts. No Post
// reward is named while Post is not built. Guest words: credit and bonus.
const mx = (pesos: number) => `MX$${pesos.toLocaleString("en-US")}`;
const credit = (pesos: number, bps: number) =>
  pesos + Math.floor((pesos * bps) / 10000);

const N = OFFER_NUMBERS;
const price = (mult: number) => N.baseMxn * mult;
const VOUCHERS = [
  {
    name: "Small",
    pay: mx(price(N.smallMult)),
    gets: mx(credit(price(N.smallMult), N.smallBonusBps)),
    bonus: `+${pct(N.smallBonusBps)}`,
  },
  {
    name: "Big",
    pay: mx(price(N.bigMult)),
    gets: mx(credit(price(N.bigMult), N.bigBonusBps)),
    bonus: `+${pct(N.bigBonusBps)}`,
  },
];

const TH = "px-5 py-4 md:px-8";

function Offers({ lang = "en" }: { lang?: LandingLang }) {
  const w = LANDING_WORDS[lang].offers;
  return (
    <section id="offers" className="border-border scroll-mt-16 border-b">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-5 py-20 md:py-24">
        <div className="flex max-w-3xl flex-col gap-4">
          <p className="text-secondary text-[12px]/4 font-semibold tracking-[0.18em] uppercase">
            {w.eyebrow}
          </p>
          <h2 className="font-display text-[28px]/[34px] font-semibold tracking-tight md:text-[44px]/[48px]">
            {w.title(
              mx(price(N.bigMult)),
              mx(credit(price(N.bigMult), N.bigBonusBps)),
            )}
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed md:text-[17px]">
            {w.line(numberWord(VOUCHERS.length, lang))}
          </p>
        </div>

        <div className="border-border bg-card shadow-ds-card rounded-ds-xl overflow-hidden border">
          <table className="w-full text-left text-[15px]">
            <thead>
              <tr className="text-muted-foreground border-border border-b text-[12px]/4 font-semibold tracking-wide uppercase">
                <th className={TH}>{w.voucher}</th>
                <th className={TH}>{w.youPay}</th>
                <th className={`${TH} hidden md:table-cell`}>{w.youGet}</th>
                <th className={`${TH} text-right`}>{w.bonus}</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {VOUCHERS.map(({ name, pay, gets, bonus }) => (
                <tr key={name} className="align-top">
                  <th scope="row" className={`${TH} font-semibold`}>
                    {name}
                  </th>
                  <td className={`${TH} tabular-nums`}>{pay}</td>
                  <td className={`${TH} hidden tabular-nums md:table-cell`}>
                    {gets}
                  </td>
                  <td
                    className={`${TH} text-primary text-right font-semibold whitespace-nowrap tabular-nums`}
                  >
                    {bonus}
                    <span className="text-muted-foreground block text-[15px]/5 font-normal md:hidden">
                      {w.get(gets)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
          {w.rules.map(({ title, body }) => (
            <li
              key={title}
              className="border-primary/40 flex flex-col gap-2 border-t-2 pt-5"
            >
              <h3 className="text-[17px]/[22px] font-semibold tracking-tight">
                {title}
              </h3>
              <p className="text-muted-foreground text-[15px] leading-relaxed">
                {body}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export { Offers };
