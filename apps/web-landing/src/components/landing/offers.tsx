import { OFFER_NUMBERS } from "@/lib/offer-numbers";
import { numberWord } from "@/lib/number-word";

// 🦚 Main § 7, Voucher Offers (MESITA-5126): what the app sells. ONE PACKAGE
// FOR EVERY PLACE (MESITA-5134): the same four vouchers everywhere, read from
// OFFER_NUMBERS (the twin of the
// `cashback_defaults` row). No credit back on bills: cashback is off in the
// MVP (MESITA-5145). Welcome is a guest's first Small at each place.
// Every reward is credit: there are no discounts. No Post
// reward is named while Post is not built. Guest words: credit and bonus.
const pct = (bps: number) => `${bps / 100}%`;
const mx = (pesos: number) => `MX$${pesos.toLocaleString("en-US")}`;
const credit = (pesos: number, bps: number) =>
  pesos + Math.floor((pesos * bps) / 10000);

const N = OFFER_NUMBERS;
const price = (mult: number) => N.baseMxn * mult;
const VOUCHERS = [
  {
    name: "Welcome",
    note: "Your first Small at each place, once",
    pay: mx(price(N.welcomeMult)),
    gets: mx(credit(price(N.welcomeMult), N.welcomeBonusBps)),
    bonus: `+${pct(N.welcomeBonusBps)}`,
  },
  {
    name: "Small",
    pay: mx(price(N.smallMult)),
    gets: mx(credit(price(N.smallMult), N.smallBonusBps)),
    bonus: `+${pct(N.smallBonusBps)}`,
  },
  {
    name: "Medium",
    pay: mx(price(N.mediumMult)),
    gets: mx(credit(price(N.mediumMult), N.mediumBonusBps)),
    bonus: `+${pct(N.mediumBonusBps)}`,
  },
  {
    name: "Big",
    pay: mx(price(N.bigMult)),
    gets: mx(credit(price(N.bigMult), N.bigBonusBps)),
    bonus: `+${pct(N.bigBonusBps)}`,
  },
];

const RULES = [
  {
    title: "Use it now, the bonus in 3 hours.",
    body: "The guest can use what they paid right away; the bonus lands 3 hours later. A meal is shorter than that, so the bonus always pays for a return visit.",
  },
  {
    title: "All credit behaves the same.",
    body: "It spends only at that place, never expires, and can be sent to another guest. Transfers are free.",
  },
  {
    title: "The place is paid when the voucher sells.",
    body: "Minus Mesita’s 5% fee. It stays in control through the credit limit in the Credits module.",
  },
];

const TH = "px-5 py-4 md:px-7";

function Offers() {
  return (
    <section id="offers" className="border-border scroll-mt-16 border-b">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-5 py-20 md:py-24">
        <div className="flex max-w-3xl flex-col gap-4">
          <p className="text-secondary text-xs font-semibold tracking-[0.18em] uppercase">
            Voucher Offers
          </p>
          <h2 className="font-display text-3xl font-semibold tracking-tight md:text-5xl">
            Pay {mx(price(N.mediumMult))}. Get{" "}
            {mx(credit(price(N.mediumMult), N.mediumBonusBps))}.
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed md:text-lg">
            {numberWord(VOUCHERS.length)} vouchers, the same at every place on
            Mesita. Use what you paid right away; the bonus lands 3 hours later.
          </p>
        </div>

        <div className="border-border bg-card shadow-elev overflow-hidden rounded-3xl border">
          <table className="w-full text-left text-[15px]">
            <thead>
              <tr className="text-muted-foreground border-border border-b text-xs font-semibold tracking-wide uppercase">
                <th className={TH}>Voucher</th>
                <th className={TH}>You pay</th>
                <th className={`${TH} hidden md:table-cell`}>You get</th>
                <th className={`${TH} text-right`}>Bonus</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {VOUCHERS.map(({ name, note, pay, gets, bonus }) => (
                <tr key={name} className="align-top">
                  <th scope="row" className={`${TH} font-semibold`}>
                    {name}
                    {note && (
                      <span className="text-muted-foreground mt-1 block text-sm font-normal">
                        {note}
                      </span>
                    )}
                  </th>
                  <td className={`${TH} tabular-nums`}>{pay}</td>
                  <td className={`${TH} hidden tabular-nums md:table-cell`}>
                    {gets}
                  </td>
                  <td
                    className={`${TH} text-primary text-right font-semibold whitespace-nowrap tabular-nums`}
                  >
                    {bonus}
                    <span className="text-muted-foreground block text-sm font-normal md:hidden">
                      Get {gets}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
          {RULES.map(({ title, body }) => (
            <li
              key={title}
              className="border-primary/40 flex flex-col gap-2 border-t-2 pt-5"
            >
              <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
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
