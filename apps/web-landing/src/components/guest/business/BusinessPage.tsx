import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { BUSINESS_URL, CONSUMER_URL } from "@/components/landing/urls";
import { MODULES, PLACE_SOLUTIONS } from "@/components/landing/solutions";
import { usd } from "@/lib/platform-prices";

// THE BUSINESS PAGE (MESITA-6567, Round 4 of the design canvas; Pato
// 2026-12-10: "THIS IS FOR BUSINESSES. Instant Liquidity that Comes with
// Future Customers. THAT IS THE VALUE PROPOSITION."): the side menu's
// Business, written for restaurants. White, ink, one type family, hairline
// cards and tables, as the guest web around it. The words of the solutions,
// the modules and the prices are the landing's own (components/landing/
// solutions.ts, lib/platform-prices.ts), so the two never disagree. It
// replaced the pink guest landing (AboutBody) at /about; `/` with the guest
// web off still draws that one.

const INK = "#171717";

/** The way a guest's prepayment becomes the place's cash: the rule, not a
 *  sample number (the place nets 95% of what the guest pays). */
const STEPS: { n: string; title: string; body: string }[] = [
  {
    n: "1",
    title: "A guest pays ahead",
    body: "They buy credit at your place in the Mesita app, and get a bonus on top for paying before the meal.",
  },
  {
    n: "2",
    title: "You get the cash now",
    body: "95% of what they paid lands in your own Stripe account the same day. Mesita never holds it.",
  },
  {
    n: "3",
    title: "They come back to eat",
    body: "The credit only spends at your place, at your menu prices. You repay it in food, not in money.",
  },
];

const NAV = [
  { href: "#how", label: "How it works" },
  { href: "#solutions", label: "Solutions" },
  { href: "#modules", label: "Modules" },
  { href: "#pricing", label: "Pricing" },
];

const PRICES: { plan: string; price: string; what: string }[] = [
  {
    plan: "Free",
    price: "US$0",
    what: "Your profile, claimed and edited by you.",
  },
  {
    plan: "Pro",
    price: `${usd("premier_pro_cents")} a year`,
    what: "Shows up higher on Home and the Map, marked Promoted.",
  },
  {
    plan: "Max",
    price: `${usd("premier_max_cents")} a year`,
    what: "Shows up highest on Home and the Map, marked Promoted.",
  },
  {
    plan: "Payments",
    price: "5% of each voucher",
    what: "No fee on bills or on spending credit.",
  },
];

function Eyebrow({ children }: { children: string }) {
  return (
    <span className="text-muted-foreground text-[13px] font-bold tracking-[0.05em] uppercase">
      {children}
    </span>
  );
}

function SectionHead({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="text-foreground text-[30px] leading-tight font-extrabold tracking-[-0.02em]">
        {title}
      </h2>
    </div>
  );
}

function Pill({
  href,
  children,
  dark = false,
}: {
  href: string;
  children: React.ReactNode;
  dark?: boolean;
}) {
  return (
    <a
      href={href}
      className={
        dark
          ? "focus-visible:ring-primary inline-flex h-13 items-center gap-2 rounded-full bg-[#171717] px-6 text-base font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2"
          : "focus-visible:ring-primary text-foreground inline-flex h-13 items-center rounded-full border border-[#cfcfcf] px-6 text-base font-semibold transition outline-none hover:bg-[#f4f4f4] focus-visible:ring-2"
      }
    >
      {children}
    </a>
  );
}

export function BusinessPage() {
  return (
    <div
      lang="en"
      className="guest-web bg-card text-foreground min-h-dvh"
      data-guest-business
    >
      {/* The page's own band: its anchors, then Open Mesita and Claim. */}
      <nav className="border-border bg-card/95 sticky top-0 z-30 flex h-[72px] items-center gap-1.5 border-b px-6 backdrop-blur lg:px-16">
        <div className="hidden items-center gap-1.5 md:flex">
          {NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-muted-foreground hover:text-foreground rounded-[10px] px-3 py-2 text-sm font-semibold transition"
            >
              {item.label}
            </a>
          ))}
        </div>
        <span className="flex-1" />
        <a href={CONSUMER_URL} className="px-4 py-2.5 text-sm font-semibold">
          Open Mesita
        </a>
        <a
          href={BUSINESS_URL}
          className="inline-flex h-10 items-center rounded-full bg-[#171717] px-[18px] text-sm font-bold text-white transition hover:opacity-90"
        >
          Claim your place
        </a>
      </nav>

      <main className="mx-auto flex max-w-[1180px] flex-col gap-20 px-6 pt-16 pb-14 lg:px-16">
        {/* HERO: the value proposition, then the two doors. */}
        <section className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_420px]">
          <div className="flex flex-col gap-5">
            <Eyebrow>Mesita for restaurants</Eyebrow>
            <h1 className="text-[44px] leading-[1.02] font-extrabold tracking-[-0.035em] md:text-[64px]">
              Instant liquidity that comes with future customers.
            </h1>
            <p className="text-muted-foreground max-w-[560px] text-[19px] leading-relaxed">
              Guests buy credit at your place before they come. You get the cash
              today; they come back to spend it, at your menu prices.
            </p>
            <p className="text-muted-foreground max-w-[560px] text-base leading-relaxed">
              No bank, no loan, no equity. Every restaurant, café and bar in the
              city is already on Mesita, and claiming yours is free.
            </p>
            <div className="mt-2 flex flex-wrap gap-2.5">
              <Pill href={BUSINESS_URL} dark>
                Claim your place
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Pill>
              <Pill href="#pricing">See pricing</Pill>
            </div>
          </div>
          {/* The three steps, as one card of rows (the hero's picture). */}
          <ol
            id="how"
            className="border-border scroll-mt-24 overflow-hidden rounded-[26px] border bg-[#f4f4f4] p-2"
          >
            {STEPS.map((s) => (
              <li
                key={s.n}
                className="bg-card mb-2 flex gap-4 rounded-[20px] p-5 last:mb-0"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#171717] text-sm font-bold text-white">
                  {s.n}
                </span>
                <span className="flex flex-col gap-1">
                  <b className="text-[15px]">{s.title}</b>
                  <span className="text-muted-foreground text-sm leading-relaxed">
                    {s.body}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section id="solutions" className="flex scroll-mt-24 flex-col gap-5">
          <SectionHead eyebrow="What you get" title="Restaurant Solutions" />
          <div className="border-border grid overflow-hidden rounded-[18px] border md:grid-cols-2">
            {PLACE_SOLUTIONS.map((s, i) => (
              <div
                key={s.name}
                className={`border-border flex flex-col gap-2 p-6 ${i > 0 ? "border-t md:border-t-0 md:border-l" : ""}`}
              >
                <b className="text-lg">{s.name}</b>
                <p className="text-muted-foreground text-[15px] leading-relaxed">
                  {s.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section id="modules" className="flex scroll-mt-24 flex-col gap-5">
          <SectionHead eyebrow="What a place gets" title="Restaurant Modules" />
          <div className="border-border grid overflow-hidden rounded-[18px] border md:grid-cols-2">
            {MODULES.map((m, i) => (
              <div
                key={m.name}
                className={`border-border flex flex-col gap-1 px-5 py-[18px] ${i > 0 ? "border-t" : ""} ${i === 1 ? "md:border-t-0" : ""} ${i % 2 === 1 ? "md:border-l" : ""}`}
              >
                <b className="text-[15px]">{m.name}</b>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  {m.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section id="pricing" className="flex scroll-mt-24 flex-col gap-5">
          <SectionHead
            eyebrow="Pricing"
            title="Pay only to rank higher, and 5% on vouchers"
          />
          <div className="border-border overflow-hidden rounded-[18px] border">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-[#f4f4f4]">
                  <th className="text-muted-foreground px-4 py-3 text-[13px] font-semibold">
                    Plan
                  </th>
                  <th className="text-muted-foreground px-4 py-3 text-[13px] font-semibold">
                    Price
                  </th>
                  <th className="text-muted-foreground px-4 py-3 text-[13px] font-semibold">
                    What it gives
                  </th>
                </tr>
              </thead>
              <tbody>
                {PRICES.map((p) => (
                  <tr key={p.plan} className="border-border border-t">
                    <td className="px-4 py-3.5 text-sm font-bold">{p.plan}</td>
                    <td className="px-4 py-3.5 text-sm tabular-nums">
                      {p.price}
                    </td>
                    <td className="text-muted-foreground px-4 py-3.5 text-sm">
                      {p.what}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section
          className="flex flex-col gap-6 rounded-[24px] p-9 text-white md:flex-row md:items-center"
          style={{ background: INK }}
        >
          <div className="flex flex-1 flex-col gap-2">
            <h2 className="text-[28px] leading-tight font-extrabold">
              Get paid before the meal.
            </h2>
            <p className="text-[15px] text-white/70">
              Claim your place for free, then turn on the vouchers you want to
              sell.
            </p>
          </div>
          <a
            href={BUSINESS_URL}
            className="inline-flex h-12 items-center gap-2 self-start rounded-full bg-white px-6 text-[15px] font-bold text-[#171717] transition hover:opacity-90 md:self-auto"
          >
            Claim your place
            <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
        </section>

        <footer className="border-border text-muted-foreground flex gap-6 border-t pt-6 text-sm">
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <span className="flex-1" />
          <span>© Mesita</span>
        </footer>
      </main>
    </div>
  );
}
