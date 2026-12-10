"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { BUSINESS_URL, CONSUMER_URL } from "@/components/landing/urls";
import { useLocale, useT } from "@/i18n/useT";
import { usd } from "@/lib/platform-prices";

// THE BUSINESS PAGE (MESITA-6567, Round 4 of the design canvas; Pato
// 2026-12-10: "THIS IS FOR BUSINESSES. Instant Liquidity that Comes with
// Future Customers. THAT IS THE VALUE PROPOSITION."): the side menu's
// Business, written for restaurants. White, ink, one type family, hairline
// cards and tables, as the guest web around it. It replaced the pink guest
// landing (AboutBody) at /about; `/` with the guest web off still draws that
// one.
//
// THREE LANGUAGES (MESITA-6570): every word is a `guest.business.*` key of
// i18n/locales/{en,es-MX,pt-BR}.json, read in the visitor's language. The
// English of the solutions and the modules COPIES components/landing/
// solutions.ts (the landing at `/` and /pricing): a rename starts on Core,
// then solutions.ts, then all three catalogs. Prices come from
// lib/platform-prices.ts, grouped as the reader's language groups them.
//
// LAYOUT: the Round 4 Business board (no max width, 0/64/56 padding, 56px
// between sections, a 400px steps panel, one cell-grid style for Solutions
// and Modules, two closing panels); the page's content wins over the
// board's words.

const INK = "#171717";

const NS = "guest.business";

/** The way a guest's prepayment becomes the place's cash: the rule, not a
 *  sample number (the place nets 95% of what the guest pays). */
const STEP_KEYS = ["s1", "s2", "s3"] as const;

const NAV: { href: string; key: string }[] = [
  { href: "#how", key: "how" },
  { href: "#solutions", key: "solutions" },
  { href: "#modules", key: "modules" },
  { href: "#pricing", key: "pricing" },
];

const PLAN_KEYS = ["free", "pro", "max", "payments"] as const;

/** In solutions.ts order. */
const SOLUTION_KEYS = ["moreCustomers", "prepaidSales"] as const;
const MODULE_KEYS = [
  "profile",
  "premier",
  "reservations",
  "payments",
  "credits",
  "vouchers",
  "checkout",
  "customers",
] as const;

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

/** The board's one cell grid (Solutions and Modules): a hairline card of
 *  two columns from md, each cell 18/20 with a top hairline but the first
 *  row's. */
function CellGrid({
  cells,
}: {
  cells: { key: string; name: string; body: string }[];
}) {
  return (
    <div className="grid overflow-hidden rounded-[18px] border border-[#e6e6e6] md:grid-cols-2">
      {cells.map((c, i) => (
        <div
          key={c.key}
          className={`flex flex-col gap-1 border-[#e6e6e6] px-5 py-[18px] ${i > 0 ? "border-t" : ""} ${i === 1 ? "md:border-t-0" : ""} ${i % 2 === 1 ? "md:border-l" : ""}`}
        >
          <b className="text-[15px]">{c.name}</b>
          <p className="text-muted-foreground text-sm leading-[1.55]">
            {c.body}
          </p>
        </div>
      ))}
    </div>
  );
}

export function BusinessPage() {
  const t = useT();
  const locale = useLocale();
  const k = (key: string, vars: Record<string, string> = {}) =>
    t(`${NS}.${key}`, vars);

  const pro = usd("premier_pro_cents", locale);
  const max = usd("premier_max_cents", locale);
  const planPrice: Record<(typeof PLAN_KEYS)[number], string> = {
    free: k("plans.free.price"),
    pro: k("plans.pro.price", { price: pro }),
    max: k("plans.max.price", { price: max }),
    payments: k("plans.payments.price"),
  };

  const solutions = SOLUTION_KEYS.map((key) => ({
    key,
    name: k(`solutions.${key}.name`),
    body: k(`solutions.${key}.body`),
  }));
  const modules = MODULE_KEYS.map((key) => ({
    key,
    name: k(`modules.${key}.name`),
    body:
      key === "premier"
        ? k("modules.premier.body", { pro, max })
        : k(`modules.${key}.body`),
  }));

  return (
    <div
      className="guest-web bg-card text-foreground min-h-dvh"
      data-guest-business
    >
      {/* The page's own band: its anchors, then Open Mesita and Claim. */}
      <nav className="bg-card/95 sticky top-0 z-30 flex h-[72px] items-center gap-1.5 border-b border-[#e6e6e6] px-6 backdrop-blur lg:px-16">
        <div className="hidden items-center gap-1.5 md:flex">
          {NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-muted-foreground hover:text-foreground rounded-[10px] px-3 py-2 text-sm font-semibold transition"
            >
              {k(`nav.${item.key}`)}
            </a>
          ))}
        </div>
        <span className="flex-1" />
        <a href={CONSUMER_URL} className="px-4 py-2.5 text-sm font-semibold">
          {k("nav.open")}
        </a>
        <a
          href={BUSINESS_URL}
          className="inline-flex h-10 items-center rounded-full bg-[#171717] px-[18px] text-sm font-bold text-white transition hover:opacity-90"
        >
          {k("nav.claim")}
        </a>
      </nav>

      <main className="flex flex-col gap-14 px-6 pt-0 pb-14 lg:px-16">
        {/* HERO: the value proposition, then the two doors. */}
        <section className="grid items-center gap-12 pt-14 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="flex flex-col gap-5">
            <Eyebrow>{k("hero.eyebrow")}</Eyebrow>
            <h1 className="text-[44px] leading-[1.02] font-extrabold tracking-[-0.035em] md:text-[64px]">
              {k("hero.title")}
            </h1>
            <p className="text-muted-foreground max-w-[560px] text-[19px] leading-relaxed">
              {k("hero.lede")}
            </p>
            <p className="text-muted-foreground max-w-[560px] text-base leading-relaxed">
              {k("hero.sub")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2.5">
              <Pill href={BUSINESS_URL} dark>
                {k("nav.claim")}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Pill>
              <Pill href="#pricing">{k("hero.seePricing")}</Pill>
            </div>
          </div>
          {/* The three steps, in the board's 400px soft panel. */}
          <ol
            id="how"
            className="scroll-mt-24 overflow-hidden rounded-[26px] bg-[#f4f4f4] p-2"
          >
            {STEP_KEYS.map((s, i) => (
              <li
                key={s}
                className="bg-card mb-2 flex gap-4 rounded-[20px] p-5 last:mb-0"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#171717] text-sm font-bold text-white">
                  {i + 1}
                </span>
                <span className="flex flex-col gap-1">
                  <b className="text-[15px]">{k(`steps.${s}.title`)}</b>
                  <span className="text-muted-foreground text-sm leading-[1.55]">
                    {k(`steps.${s}.body`)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section id="solutions" className="flex scroll-mt-24 flex-col gap-5">
          <SectionHead
            eyebrow={k("sections.solutionsEyebrow")}
            title={k("sections.solutionsTitle")}
          />
          <CellGrid cells={solutions} />
        </section>

        <section id="modules" className="flex scroll-mt-24 flex-col gap-5">
          <SectionHead
            eyebrow={k("sections.modulesEyebrow")}
            title={k("sections.modulesTitle")}
          />
          <CellGrid cells={modules} />
        </section>

        <section id="pricing" className="flex scroll-mt-24 flex-col gap-5">
          <SectionHead
            eyebrow={k("sections.pricingEyebrow")}
            title={k("sections.pricingTitle")}
          />
          <div className="overflow-hidden rounded-[18px] border border-[#e6e6e6]">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-[#f4f4f4]">
                  <th className="text-muted-foreground px-4 py-3 text-[13px] font-semibold">
                    {k("table.plan")}
                  </th>
                  <th className="text-muted-foreground px-4 py-3 text-[13px] font-semibold">
                    {k("table.price")}
                  </th>
                  <th className="text-muted-foreground px-4 py-3 text-[13px] font-semibold">
                    {k("table.what")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {PLAN_KEYS.map((p) => (
                  <tr key={p} className="border-t border-[#e6e6e6]">
                    <td className="px-4 py-3.5 text-sm font-bold">
                      {k(`plans.${p}.name`)}
                    </td>
                    <td className="px-4 py-3.5 text-sm tabular-nums">
                      {planPrice[p]}
                    </td>
                    <td className="text-muted-foreground px-4 py-3.5 text-sm">
                      {k(`plans.${p}.what`)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* The close: two equal panels, the place's door and the guest's. */}
        <section className="grid gap-4 md:grid-cols-2">
          <div
            className="flex flex-col items-start gap-6 rounded-[24px] p-9 text-white"
            style={{ background: INK }}
          >
            <div className="flex flex-col gap-2">
              <h2 className="text-[28px] leading-tight font-extrabold">
                {k("close.title")}
              </h2>
              <p className="text-[15px] text-white/70">{k("close.body")}</p>
            </div>
            <a
              href={BUSINESS_URL}
              className="mt-auto inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 text-[15px] font-bold text-[#171717] transition hover:opacity-90"
            >
              {k("close.claim")}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </a>
          </div>
          <div className="flex flex-col items-start gap-6 rounded-[24px] bg-[#f4f4f4] p-9">
            <div className="flex flex-col gap-2">
              <h2 className="text-[28px] leading-tight font-extrabold">
                {k("close.guestTitle")}
              </h2>
              <p className="text-muted-foreground text-[15px]">
                {k("close.guestBody")}
              </p>
            </div>
            <Link
              href="/app"
              className="mt-auto inline-flex h-12 items-center rounded-full bg-[#00d66f] px-6 text-[15px] font-bold text-[#171717] transition hover:opacity-90"
            >
              {t("guest.getApp.button")}
            </Link>
          </div>
        </section>

        <footer className="text-muted-foreground flex gap-6 border-t border-[#e6e6e6] pt-6 text-sm">
          <Link href="/terms">{k("footer.terms")}</Link>
          <Link href="/privacy">{k("footer.privacy")}</Link>
          <span className="flex-1" />
          <span>{k("footer.copyright")}</span>
        </footer>
      </main>
    </div>
  );
}
